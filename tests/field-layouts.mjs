import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openWorld, validateRoutes} from '../docs/js/world.mjs';
import {entries, replay, W} from '../docs/js/data.mjs';
import {distance, neighbors, Pathfinder} from '../docs/js/search.mjs';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const data = openWorld(read('../docs/data/world.json')).data;
const finder = new Pathfinder({data});
const layout = name => read('../planning/field-layouts/' + name + '.json');
const tile = (x, y) => y * W + x;

// Compare step counts before and after placement, and whether the tile sequence changes.
const cases = [
  ['15380-sando', 3, [[20, 20, false]]],
  ['63305-yangyang', 4, [[20, 20, false]]],
  ['63305-gongan', 11, [[11, 12, true], [26, 26, false]]],
  ['65349-buchun', 3, [[10, 10, false]]],
  ['guangling-north', 18, [[23, 23, true], [12, 22, true], [14, 14, true]]],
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
      assert.deepEqual([before.tiles.length - 1, after.tiles.length - 1, changed], estimates[i]);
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

const wuyiObserved = read('./support/wuyi-game-observations.json');
const wuyi = layout('wuyi-only');
const [wuyiStart, wuyiGoal] = wuyi.routes[0];
const beforeTiles = wuyiObserved.before.tiles.map(([x, y]) => tile(x, y));
const afterTiles = wuyiObserved.after.tiles.map(([x, y]) => tile(x, y));
const unitComparison = read('./support/wuyi-unit-comparison.json');
const [manChong, panZhang] = unitComparison.observations;
const traitFree = read('./support/wuyi-trait-free-comparison.json');

test('관련 개성 없는 세 편성의 B·C 관측은 시설을 피하며 장합·위연의 경로가 같다', () => {
  const blocked=finder.blocks(wuyi.plan);
  const rows=traitFree.observations;
  assert.equal(rows.filter(r=>r.identityEvidence==='screen').length,5);
  assert.equal(rows.filter(r=>r.identityEvidence==='context').length,1);
  for(const row of rows) {
    const path=row.tiles.map(([x,y])=>tile(x,y));
    assert.equal(path[0],wuyiStart);
    assert.equal(path.at(-1),tile(...row.goal));
    assert.equal(path.length-1,row.moves);
    assert.ok(path.every(t=>!blocked.has(t)));
    assert.ok(path.slice(1).every((t,i)=>distance(path[i],t)===1));
  }
  for(const target of ['B','C']) {
    const group=rows.filter(r=>r.target===target);
    const zhangHe=group.find(r=>r.officer==='장합');
    const weiYan=group.find(r=>r.officer==='위연');
    assert.deepEqual(zhangHe.tiles,weiYan.tiles);
    assert.equal(zhangHe.landMobility,30);
    assert.equal(weiYan.landMobility,21);
    assert.notDeepEqual(group.find(r=>r.officer==='라비').tiles,weiYan.tiles);
  }
});

test('만총·반장으로 확인된 우이 두 출진선은 같은 시설을 피하며 각각 21칸·19칸이다', () => {
  const blocked = finder.blocks(wuyi.plan);
  for (const row of unitComparison.observations) {
    const path = row.tiles.map(([x,y]) => tile(x,y));
    assert.equal(path[0], wuyiStart);
    assert.equal(path.at(-1), wuyiGoal);
    assert.equal(path.length-1, row.moves);
    assert.ok(path.every(t => !blocked.has(t)));
    assert.ok(path.slice(1).every((t,i) => distance(path[i],t) === 1));
  }
  assert.deepEqual(manChong.tiles, wuyiObserved.after.tiles);
  assert.ok(panZhang.tiles.some(([x,y]) => x===192 && y===91));
  assert.ok(panZhang.tiles.some(([x,y]) => x===189 && y===93));
});

test('장수가 확인된 반장·장사의 우이 19칸 출진선은 현재 공통 탐색과 전체 순서가 같다', () => {
  assert.deepEqual(finder.route(wuyiStart,wuyiGoal,wuyi.plan).tiles,
    panZhang.tiles.map(([x,y]) => tile(x,y)));
});

test('만총 A 습지 13칸과 B 대하 16칸 관측은 같은 시설에서 연속된 육각 경로다', () => {
  const blocked = finder.blocks(wuyi.plan);
  const [a,b] = unitComparison.targetObservations;
  assert.deepEqual([a.goal,b.goal],[[192,91],[192,92]]);
  assert.deepEqual([a.moves,b.moves],[13,16]);
  for (const row of [a,b]) {
    const path=row.tiles.map(([x,y])=>tile(x,y));
    assert.equal(path.length-1,row.moves);
    assert.equal(path[0],wuyiStart);
    assert.equal(path.at(-1),tile(...row.goal));
    assert.ok(path.every(t=>!blocked.has(t)));
    assert.ok(path.slice(1).every((t,i)=>distance(path[i],t)===1));
  }
  assert.deepEqual(b.tiles,manChong.tiles.slice(0,17));
  assert.equal(a.tiles.some(([x,y])=>x===194 && y===89),false);
  assert.equal(b.tiles.some(([x,y])=>x===194 && y===89),true);
});

test('만총 A 목표의 습지 직진 13칸은 현재 공통 탐색과 전체 순서가 같다', () => {
  const a=unitComparison.targetObservations[0];
  assert.deepEqual(finder.route(wuyiStart,tile(...a.goal),wuyi.plan,[],{formation:4,policyLevel:5}).tiles,
    a.tiles.map(([x,y])=>tile(x,y)));
});

test('우이 출진선 판독 자료는 두 시점 모두 인접 칸으로 연결되고 배치 시설을 피한다', () => {
  assert.deepEqual(entries(replay(data, wuyi.plan, wuyi.removedWalls)), wuyi.plan);
  assert.deepEqual(validateRoutes(data, wuyi.routes), [[tile(185, 82), tile(187, 93)]]);
  assert.deepEqual([beforeTiles.length - 1, afterTiles.length - 1], [12, 21]);
  for (const path of [beforeTiles, afterTiles]) {
    assert.equal(path[0], wuyiStart);
    assert.equal(path.at(-1), wuyiGoal);
    assert.ok(path.slice(1).every((t, i) => distance(path[i], t) === 1));
  }
  const blocked = finder.blocks(wuyi.plan);
  assert.ok(afterTiles.every(t => !blocked.has(t)));
});

test('공사 부대 표식이 사라진 우이 화면도 같은 아홉 지점에서 경로가 꺾인다', () => {
  const directions = afterTiles.slice(1).map((next, i) => neighbors(afterTiles[i]).indexOf(next));
  const turns = afterTiles.slice(1, -1).filter((_, i) => directions[i] !== directions[i + 1]);
  assert.deepEqual(turns, wuyiObserved.repeatAfter.turns.map(([x, y]) => tile(x, y)));
});

test('하비 → 우이 건설 전 과거 출진선 전체 12칸 대조', {
  todo:'당시 부대 미확정. 방원·추행 Lv5는 일치하고 기본 장사 Lv5는 12칸이지만 순서가 다르다.',
}, () => {
  assert.deepEqual(finder.route(wuyiStart, wuyiGoal, []).tiles, beforeTiles);
});

test('만총·방원 Lv5의 하비 → 우이 시설 8개 배치 후 21칸 대조', () => {
  assert.deepEqual(finder.route(wuyiStart, wuyiGoal, wuyi.plan,[],{formation:4,policyLevel:5}).tiles,
    manChong.tiles.map(([x,y]) => tile(x,y)));
});

const riverLayout = layout('wuyi-haixi-checks');
const riverTargets = wuyiObserved.riverTargets;

test('해서항 관측 두 건과 당읍 후속 시험은 우이 8개 배치를 공유한다', () => {
  assert.deepEqual(entries(replay(data, riverLayout.plan, riverLayout.removedWalls)), wuyi.plan);
  const routes = validateRoutes(data, riverLayout.routes);
  assert.deepEqual(routes, [[wuyiStart, tile(192, 94)], [wuyiStart, tile(198, 92)], [wuyiStart, tile(186, 96)]]);
  const blocked = finder.blocks(riverLayout.plan);
  assert.equal(riverTargets.length, 2);
  for (const [i, observation] of riverTargets.entries()) {
    const path = observation.tiles.map(([x, y]) => tile(x, y));
    assert.equal(path.length - 1, 18);
    assert.deepEqual([path[0], path.at(-1)], routes[i]);
    assert.equal(tile(...observation.goal), routes[i][1]);
    assert.ok(path.every(t => !blocked.has(t)));
    assert.ok(path.slice(1).every((t, j) => distance(path[j], t) === 1));
  }
});

for (const observation of riverTargets) {
  const [x, y] = observation.goal;
  const options = x === 192 && y === 94
    ? {todo: '당시 부대 미확정. 만총·방원 Lv5는 사진의 18칸과 일치하고 기본 장사 Lv5는 16칸이다.'} : {};
  test('하비 → 해서항 대하 (' + x + ',' + y + ') 실측 타일 순서 대조', options, () => {
    const actual = finder.route(wuyiStart, tile(x, y), riverLayout.plan);
    assert.deepEqual(actual.tiles, observation.tiles.map(([tx, ty]) => tile(tx, ty)));
  });
}

const tangyiLayout = layout('tangyi-west');
const tangyiTargets = wuyiObserved.tangyiTargets;
const visiblePaths = tangyiTargets.map(o => o.visibleTiles.map(([x, y]) => tile(x, y)));

test('당읍의 서쪽 통로와 모래 목표 출진선이 판독 좌표를 잇고 우이의 여덟 시설을 피한다', () => {
  const [southwest, northeast, sand] = visiblePaths;
  assert.deepEqual(northeast, southwest.slice(0, northeast.length));
  assert.deepEqual([northeast[0], northeast.at(-1)], [tile(184, 83), tile(183, 98)]);
  assert.deepEqual([southwest.length - 1, northeast.length - 1], [21, 15]);
  assert.deepEqual([sand[0], sand.at(-2), sand.at(-1)], [tile(185, 84), tile(185, 96), tile(186, 96)]);
  assert.equal(sand.length - 1, 13);
  const wall = tile(180, 100);
  assert.deepEqual(tangyiLayout.plan, wuyi.plan);
  assert.deepEqual(tangyiLayout.removedWalls, [wall]);
  assert.deepEqual(validateRoutes(data, tangyiLayout.routes), [
    [wuyiStart, tile(179, 103)], [wuyiStart, tile(183, 98)], [wuyiStart, tile(186, 96)],
  ]);
  assert.equal(replay(data, tangyiLayout.plan, tangyiLayout.removedWalls).kind[wall], 0);
  const withReferenceWalls = finder.blocks(wuyi.plan);
  assert.deepEqual(southwest.filter(t => withReferenceWalls.has(t)), [wall]);
  const blocked = finder.blocks(tangyiLayout.plan, tangyiLayout.removedWalls);
  for (const [i, observation] of tangyiTargets.entries()) {
    const path = visiblePaths[i];
    assert.ok(path.every(t => !blocked.has(t)));
    assert.ok(path.slice(1).every((t, j) => distance(path[j], t) === 1));
    assert.equal(distance(path.at(-1), tile(...observation.goal)), observation.goalInferred ? 1 : 0);
  }
});

for (const [i, observation] of tangyiTargets.entries()) {
  const [x, y] = observation.goal;
  test('하비 → 당읍 (' + x + ',' + y + ') 기본 토성 한 곳 제거 후 관측 구간 재현', () => {
    const expected = visiblePaths[i];
    const route = finder.route(wuyiStart, tile(x, y), tangyiLayout.plan, tangyiLayout.removedWalls).tiles;
    const start = route.indexOf(expected[0]);
    const end = route.indexOf(expected.at(-1));
    assert.ok(start >= 0 && end >= start);
    assert.deepEqual(route.slice(start, end + 1), expected);
  });
}
