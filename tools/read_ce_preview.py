"""Read the open CE 1.0.2 march-preview panel without changing the game."""
import argparse
import ctypes
from ctypes import wintypes
import json
from pathlib import Path
import struct
import sys

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--analysis-dir', type=Path, required=True)
parser.add_argument('--pid', type=int, required=True)
parser.add_argument('--output', type=Path, required=True)
args = parser.parse_args()
sys.dont_write_bytecode = True
sys.path.insert(0, str(args.analysis_dir.resolve()))
from check_wall_preview import GameReader


def vector(game, address, maximum):
    begin, end, capacity = struct.unpack('<QQQ', game.read(address, 24))
    if not 0 <= end-begin <= maximum or (end-begin) % 8 or not end <= capacity:
        raise ValueError('Invalid preview vector')
    return [v for v, in struct.iter_unpack('<Q', game.read(begin, end-begin))]


def active_states(game):
    query = game.k.VirtualQueryEx
    query.argtypes = [wintypes.HANDLE, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_size_t]
    query.restype = ctypes.c_size_t
    info = ctypes.create_string_buffer(48)
    needle = struct.pack('<Q', game.base+0x145a298)
    current = 0
    while query(game.process, current, info, 48) == 48:
        address, _, _, length, state, protection, kind = struct.unpack_from('<QQI4xQIII', info)
        if length <= 0:
            break
        current = address+length
        if state != 0x1000 or kind != 0x20000 or protection not in (4, 8):
            continue
        for begin in range(address, current, 4*1024*1024):
            try:
                raw = game.read(begin, min(4*1024*1024, current-begin))
            except OSError:
                continue
            index = raw.find(needle)
            while index >= 0:
                if (begin+index) % 8 == 0:
                    yield begin+index
                index = raw.find(needle, index+8)


def read_panel(game, state):
    hexes = game.q(game.root+0xe270)
    results = []
    for panel in vector(game, state+0x578, 256):
        endpoints = [(value-hexes)//32 for value in vector(game, panel, 80)]
        if len(endpoints) < 2 or any(t < 0 or t >= 48400 for t in endpoints):
            raise ValueError('Invalid preview endpoints')
        units = []
        for address in vector(game, panel+0x30, 2048):
            row = struct.unpack('<32I', game.read(address, 128))
            units.append(dict(type=row[0], officer=row[1], troops=row[3], formation=row[4],
                              ship=row[5], selected=row[27], days=row[28]))
        begin, end = struct.unpack('<QQ', game.read(panel+0x18, 16))
        if not 0 < end-begin <= 1280 or (end-begin) % 16:
            raise ValueError('Invalid preview legs')
        legs = []
        for pointer, count, cost in struct.iter_unpack('<QII', game.read(begin, end-begin)):
            if not 1 <= count <= 1320:
                raise ValueError('Invalid preview path length')
            tiles = list(struct.unpack('<'+'I'*count, game.read(pointer, count*4)))
            if any(t >= 48400 for t in tiles):
                raise ValueError('Invalid preview path')
            legs.append({'tiles':tiles, 'cost':cost})
        results.append({'endpoints':endpoints, 'units':units, 'legs':legs})
    return results


game = GameReader(args.pid)
try:
    if game.read(game.base+0x96da, 8) != bytes.fromhex('0f1042640f114164'):
        raise ValueError('CE code signature differs')
    for state in active_states(game):
        try:
            first = read_panel(game, state)
            second = read_panel(game, state)
        except (OSError, ValueError):
            continue
        if not first or first != second:
            continue
        result = {'version':1, 'source':'active-preview-panel', 'buildTimestamp':hex(game.timestamp), 'panels':first}
        args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
        print(json.dumps(result, ensure_ascii=False))
        break
    else:
        raise RuntimeError('No stable open march preview found')
finally:
    game.close()
