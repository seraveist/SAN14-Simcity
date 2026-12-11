import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {W, size} from '../docs/js/data.mjs';
import {openWorld, cityAt} from '../docs/js/world.mjs';
import {Pathfinder, distance} from '../docs/js/search.mjs';

const read = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const original = openWorld(read('../docs/data/world.json')).data;
const wuyi = read('../planning/field-layouts/wuyi-only.json');
const origin = wuyi.routes[0][0];
const axialY = tile => Math.floor(tile / W) - Math.ceil((tile % W) / 2);

test('같은 지형과 시설을 다른 좌표·도시 및 일반 출발 타일로 옮겨도 경로가 같다', () => {
  let expected;
  const targets = [origin, 23037, 22195, 60 * W + 60, 60 * W + 61];
  for (const start of targets) {
    for (const cityOrigin of [true, false]) {
      const dx = start % W - origin % W;
      const dz = axialY(start) - axialY(origin);
      const translate = tile => {
        const x = tile % W + dx;
        const y = axialY(tile) + dz + Math.ceil(x / 2);
        return y * W + x;
      };
      const tiles = Array.from({length:size}, () => [0,0,0,0,0,0]);
      const sourceCity = cityAt(original, origin);
      const inverse = new Map();
      for (const [tile, cell] of original.tiles.entries()) {
        if (distance(tile, origin) > 24) continue;
        const moved = translate(tile);
        assert.ok(moved >= 0 && moved < size);
        tiles[moved] = cell.slice();
        if (!cityOrigin && cityAt(original, tile) === sourceCity) tiles[moved][3] = 0;
        inverse.set(moved, tile);
      }
      const areas = original.areas.map(area => ({...area, center:translate(area.center)}));
      const finder = new Pathfinder({data:{...original, tiles, areas}});
      const plan = wuyi.plan.map(([tile, kind]) => [translate(tile), kind]);
      const path = finder.route(start, translate(wuyi.routes[0][1]), plan).tiles;
      const restored = path.map(tile => inverse.get(tile));
      expected ??= restored;
      assert.deepEqual(restored, expected, 'origin ' + start + ', city ' + cityOrigin);
    }
  }
});

test('관측 네 경로의 비용 제약은 양수 가도 비용에서 동시에 성립할 수 없다', () => {
  const ref = read('./reference.json');
  const catalog = read('./support/routes.json');
  const observed = read('./support/wuyi-game-observations.json');
  const tile = ([x, y]) => y * W + x;
  const samples = {
    reference: ref.cases,
    checks: catalog.checks,
    before: [{tiles:observed.before.tiles.map(tile), plan:[]}],
    river: observed.riverTargets.map(row => ({tiles:row.tiles.map(tile), plan:wuyi.plan})),
  };
  const finder = new Pathfinder({data:original});
  const combined = Array(original.terrain_names.length).fill(0);
  for (const row of read('./support/terrain-cost-conflicts.json')) {
    const sample = samples[row.source][row.index];
    const expected = sample.tiles, alternate = row.alternative;
    assert.equal(expected[0], alternate[0]);
    assert.equal(expected.at(-1), alternate.at(-1));
    const allowedCities = new Set([cityAt(original, expected[0]), cityAt(original, expected.at(-1))]);
    const blocked = finder.blocks(sample.plan);
    for (const path of [expected, alternate]) {
      assert.ok(path.every(t => !blocked.has(t)));
      assert.ok(path.slice(1).every((t, i) => finder.edges[path[i]].includes(t)));
      assert.ok(path.every(t => cityAt(original, t) === null || allowedCities.has(cityAt(original, t))));
    }
    for (const t of expected.slice(1)) combined[original.tiles[t][0]] += row.multiplicity;
    for (const t of alternate.slice(1)) combined[original.tiles[t][0]] -= row.multiplicity;
  }
  // If every observed route minimizes the same additive terrain costs,
  // each observed-minus-alternative sum is <= 0. Their weighted sum is 2 * road cost.
  const roadOnly = Array(combined.length).fill(0);
  roadOnly[original.terrain_names.indexOf('가도')] = 2;
  assert.deepEqual(combined, roadOnly);
});

