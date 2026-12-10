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
  ['wuyi-only', 8, [[11, 12, 16, 19, true]]],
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

test('우이 실측 순서에서 군사시설 간격과 하비 경계의 한도 표시를 구분한다', () => {
  const file = layout('wuyi-only');
  const [tower, ...walls] = file.plan;
  const photo = layout('guangling-north');
  assert.deepEqual([tower, ...walls], [photo.plan[7], ...photo.plan.slice(0, 7)]);
  const board = replay(data, []);
  const near = tile(186, 91), far = tile(185, 91);
  const inside = tile(186, 86), across = tile(187, 86);
  assert.ok([near, far, inside, across].every(t => board.mask(t, 3) === 0 && board.mask(t, 9) === 0));
  board.add(...tower);
  assert.deepEqual([board.mask(near, 3), board.mask(near, 9), board.mask(far, 3), board.mask(far, 9)], [256, 0, 0, 0]);
  assert.equal(board.constructionAt(near).restriction, 'partial');
  for (const wall of walls.slice(0, -1)) board.add(...wall);
  assert.deepEqual([board.mask(inside, 9), board.mask(across, 9)], [0, 0]);
  board.add(...walls.at(-1));
  assert.deepEqual([board.mask(inside, 9), board.mask(across, 9)], [32, 0]);
  assert.equal(board.constructionAt(inside).restriction, 'cap');

  const chains = photo.plan.filter(([,kind]) => kind === 16);
  assert.equal(chains.length, 2);
  const [from, to] = file.routes[0];
  const withChains = finder.route(from, to, [...file.plan, ...chains]);
  assert.deepEqual(withChains, finder.route(from, to, photo.plan));
});
