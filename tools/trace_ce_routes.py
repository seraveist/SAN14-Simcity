"""Replay CE 1.0.2 previews using the existing Windows offline analysis library.

The process adapter opens QUERY_INFORMATION | VM_READ. Game functions run only
inside Unicorn. Public output contains numeric inputs and results. The optional
page cache is private and should be stored beside the original local fixtures.
"""
import argparse
import contextlib
import gzip
import hashlib
import io
import json
from pathlib import Path
import struct
import sys

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--analysis-dir', type=Path, required=True)
source = parser.add_mutually_exclusive_group(required=True)
source.add_argument('--pid', type=int)
source.add_argument('--snapshot', type=Path)
parser.add_argument('--suite', choices=['wuyi', 'legacy'], required=True)
parser.add_argument('--output', type=Path, required=True)
parser.add_argument('--cache-output', type=Path)
args = parser.parse_args()
sys.dont_write_bytecode = True
sys.path.insert(0, str(args.analysis_dir.resolve()))
from build_board import Engine, Snapshot
from check_wall_preview import GameReader
from unicorn import UC_HOOK_CODE
from unicorn.x86_const import UC_X86_REG_RAX, UC_X86_REG_RBP, UC_X86_REG_RBX
from unicorn.x86_const import UC_X86_REG_R8, UC_X86_REG_XMM0, UC_X86_REG_XMM7

ROOT = Path(__file__).resolve().parents[1]
read_json = lambda path: json.loads(path.read_text(encoding='utf8'))


def float32(raw):
    return struct.unpack('<f', struct.pack('<I', raw & 0xffffffff))[0]


class CostTrace(Engine):
    query_functions = Engine.query_functions | {0x2b2550, 0xbf1b0}

    def __init__(self, game, cache):
        super().__init__(game, cache)
        self.hexes = self.q(self.root + 0xe270)
        self.search_costs = []
        self.heuristic = None
        self.current_tile = None

        def begin(vm, *unused):
            self.current_tile = (vm.reg_read(UC_X86_REG_R8) - self.hexes) // 32

        def divide(vm, *unused):
            pointer = vm.reg_read(UC_X86_REG_RBX) + 0x28
            speed = struct.unpack('<f', self.get(pointer, 4))[0]
            raw = vm.reg_read(UC_X86_REG_RBP) & 0xffffffff
            terrain = self.get(self.hexes + self.current_tile * 32 + 16, 1)[0]
            self.search_costs.append({'terrain': terrain, 'raw': raw, 'speed': speed})

        def record_heuristic(vm, *unused):
            self.heuristic = float32(vm.reg_read(UC_X86_REG_XMM7))

        for offset, callback in [(0x187880, begin), (0x187a50, divide), (0x185503, record_heuristic)]:
            self.vm.hook_add(UC_HOOK_CODE, callback, begin=self.base+offset, end=self.base+offset)

    def profile(self, formation, board):
        terrain = {}
        for kind in [*range(1, 19), 24]:
            tile = next(i for i, row in enumerate(board) if row[0] == kind)
            descriptor = self.q(self.root + 0x73860 + 8 * kind)
            flags = self.get(descriptor + 0x2c, 1)[0]
            form = self.q(self.root + 0x77428 + 8 * (12 if flags & 2 else formation))
            raw = self.call(0xbf1b0, descriptor)
            self.call(0x2b2550, self.work+0x2000, form, 0, 0, self.hexes+32*tile)
            speed = float32(self.vm.reg_read(UC_X86_REG_XMM0))
            terrain[str(kind)] = {'raw': raw, 'speed': speed, 'flags': flags}
        # Native search supplies a temporary ROAD hex, not the officer's source hex.
        road = next(i for i, row in enumerate(board) if row[0] == 2)
        self.call(0x2b2550, self.work+0x2000, self.q(self.root+0x77428+8*formation), 0, 0, self.hexes+32*road)
        base_speed = float32(self.vm.reg_read(UC_X86_REG_XMM0))
        return {'baseSpeed': base_speed, 'heuristic': self.heuristic, 'terrain': terrain}


def cases():
    if args.suite == 'legacy':
        catalog = read_json(ROOT/'tests/support/routes.json')
        for index, row in enumerate(catalog['cases']+catalog['checks']):
            yield {'id': 'CE-'+str(index+1), 'officer': 3001 if row['tiles'][0] == 22195 else 114,
                   'formation': 6, 'tiles': row['tiles'], 'plan': row['plan'], 'identity': 'reference'}
    else:
        officers = {'만총':842, '반장':781, '라비':3001, '장합':618, '위연':189}
        formations = {'장사':6, '방원':4, '추행':7}
        plan = read_json(ROOT/'planning/field-layouts/wuyi-only.json')['plan']
        for file in ['wuyi-unit-comparison.json', 'wuyi-trait-free-comparison.json']:
            rows = read_json(ROOT/'tests/support'/file)
            for row in rows['observations']+rows.get('targetObservations', []):
                yield {'id': row['id'], 'officer': officers[row['officer']],
                       'formation': formations[row['formation']], 'tiles': [y*220+x for x,y in row['tiles']],
                       'plan': plan, 'identity': row.get('identityEvidence', 'screen')}


def collect(game):
    cache = dict(getattr(game, 'pages', {}))
    probe = CostTrace(game, cache)
    if probe.get(game.base+0x96da, 8) != bytes.fromhex('0f1042640f114164'):
        raise ValueError('CE KO 1.0.2 code signature differs')
    timestamp = None
    if args.pid or game.base in game.pages:
        pe_offset = int.from_bytes(probe.get(game.base+0x3c, 4), 'little')
        timestamp = int.from_bytes(probe.get(game.base+pe_offset+8, 4), 'little')
    if timestamp is not None and timestamp != 0x6ad06f53:
        raise ValueError('Unrecognized CE build')
    code_digests = {hex(offset): hashlib.sha256(probe.get(game.base+offset, 64)).hexdigest()
                    for offset in [0x355070, 0x7c5000, 0x184d60, 0x187880, 0x2b2550]}
    raw_hex = probe.get(probe.hexes, 48400*32)
    objects = probe.q(game.root+0x6da98)
    board = []
    objects_seen = {}
    for i in range(48400):
        row = raw_hex[i*32:i*32+32]
        slot = int.from_bytes(row[26:28], 'little')
        if slot not in objects_seen:
            objects_seen[slot] = probe.get(objects+slot*32, 32)
        obj = objects_seen[slot]
        board.append([row[16], int.from_bytes(row[18:20], 'little'), obj[18]])
    result = {'version': 1, 'suite': args.suite, 'buildTimestamp': hex(timestamp) if timestamp else None,
              'codeDigests64': code_digests, 'profiles': {}, 'cases': []}
    for row in cases():
        vm = CostTrace(game, cache)
        if args.suite == 'legacy':
            for tile, kind, who in row['plan']:
                vm.install(tile, kind, [45, 1, 3][who])
        else:
            for tile, kind in row['plan']:
                if board[tile][2] != kind:
                    raise ValueError('Current Wuyi layout differs at tile '+str(tile))
        with contextlib.redirect_stdout(io.StringIO()):
            actual = vm.route(row['officer'], row['formation'], row['tiles'][0], row['tiles'][-1])
        key = str(row['officer'])+'-'+str(row['formation'])
        if key not in result['profiles']:
            profile = vm.profile(row['formation'], board)
            profile.update(officer=row['officer'], formation=row['formation'], ship=12, troops=1000)
            result['profiles'][key] = profile
        terrain_inputs = list({tuple(c.items()): c for c in vm.search_costs}.values())
        # Check that the sampled terrain profile describes every edge the search actually evaluated.
        for edge in terrain_inputs:
            value = result['profiles'][key]['terrain'][str(edge['terrain'])]
            if edge['raw'] != value['raw'] or edge['speed'] != value['speed']:
                raise ValueError('Location-dependent input detected in '+row['id'])
        entry = dict(id=row['id'], profile=key, plan=[p[:2] for p in row['plan']],
                     identity=row['identity'], observed=row['tiles'], native=actual,
                     historicalMatch=actual['tiles']==row['tiles'])
        result['cases'].append(entry)
        args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
        print(row['id'], 'match', entry['historicalMatch'], 'moves', len(actual['tiles'])-1, flush=True)
    if args.cache_output:
        target = args.cache_output.resolve()
        if target.is_relative_to(ROOT):
            raise ValueError('Store private memory pages outside the repository')
        with gzip.open(target, 'wb') as file:
            file.write(struct.pack('<QQI', game.base, game.root, len(cache)))
            for address, raw in sorted(cache.items()):
                file.write(struct.pack('<Q', address)+raw)


game = GameReader(args.pid) if args.pid else Snapshot(args.snapshot)
try:
    collect(game)
finally:
    if args.pid:
        game.close()
