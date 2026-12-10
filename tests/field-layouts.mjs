import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openWorld, validateRoutes} from '../docs/js/world.mjs';
import {entries, replay, W} from '../docs/js/data.mjs';
import {Pathfinder} from '../docs/js/search.mjs';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const data = openWorld(read('../docs/data/world.json')).data;
const finder = new Pathfinder({data}, read('../docs/data/movement.json'));
const layout = name => read('../planning/field-layouts/' + name + '.json');
const tile = (x, y) => y * W + x;

// Numbers below are v0.1 route outputs for our endpoints, not observed game days.
const cases = [
  ['15380-sando', 3, [[14, 20, 14, 20, false]]],
  ['63305-yangyang', 4, [[14, 20, 14, 20, false]]],
  ['63305-gongan', 11, [[10, 11, 11, 12, true], [21, 26, 21, 26, false]]],
  ['65349-buchun', 3, [[7, 10, 7, 10, false]]],
  ['guangling-north', 18, [[16, 23, 17, 23, true], [11, 12, 18, 22, true], [13, 14, 13, 14, true]]],
];

for (const [name, count, estimates] of cases) {
  test(name + ' 사진 판독 좌표를 배치 파일로 불러오고 경로를 비교한다', () => {
    const file = layout(name);
    assert.equal(file.version, 4);
    assert.equal(file.map, 'ce-world-1');
    const board = replay(data, file.plan, file.removedWalls);
    assert.deepEqual(entries(board), file.plan);
    const occupied = new Set(file.plan.map(([t]) => t));
    assert.equal(occupied.size, count);
    const routes = validateRoutes(data, file.routes);
    assert.equal(routes.length, estimates.length);
    for (const [i, [from, to]] of routes.entries()) {
      const before = finder.route(from, to, []);
      const after = finder.route(from, to, file.plan, file.removedWalls);
      assert.ok(after.tiles.every(t => !occupied.has(t)));
      const changed = before.tiles.some((t, j) => t !== after.tiles[j]) || before.tiles.length !== after.tiles.length;
      assert.deepEqual([before.days, before.tiles.length - 1, after.days, after.tiles.length - 1, changed], estimates[i]);
    }
  });
}

test('우이 토성 일곱 개와 군사시설 한 개를 건설하면 아홉 번째 토성은 한도로 막힌다', () => {
  const sample = layout('guangling-north').plan.slice(0, 8);
  assert.deepEqual(sample.map(([, kind]) => kind), [9, 9, 9, 9, 9, 9, 9, 6]);
  const area = data.areas.findIndex(a => a.name === '우이');
  assert.ok(sample.every(([t]) => data.tiles[t][1] === area));
  assert.equal(data.areas[area].cap, 8);
  assert.equal(data.areas.find(a => a.name === '당읍').cap, 12);
  const next = tile(186, 86);
  const board = replay(data, sample.slice(0, 7));
  assert.equal(board.mask(next, 9), 0);
  for (const finalKind of [6, 5]) { // PK image uses a catapult. The independent account describes an arrow tower.
    board.add(sample[7][0], finalKind);
    assert.equal(board.usage[area], 8);
    assert.equal(board.mask(next, 9), 32);
    assert.equal(board.constructionAt(next).restriction, 'cap');
    assert.throws(() => board.add(next, 9));
    board.undo();
    assert.equal(board.mask(next, 9), 0);
  }
});
