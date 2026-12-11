import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {data,finder,costs,tile,xy,search,sum} from './route-conditions.mjs';
import {distance} from '../docs/js/search.mjs';
import {cityAt,passable} from '../docs/js/world.mjs';
const read=p=>JSON.parse(fs.readFileSync(new URL(p,import.meta.url),'utf8'));
const proof=read('./support/mobility-cost-conflicts.json');
const observations=read('./support/wuyi-trait-free-comparison.json').observations;
const blocked=finder.blocks(read('../planning/field-layouts/wuyi-only.json').plan);
const counts=path=>{
 const n=new Array(25).fill(0);
 path.slice(0,-1).forEach(t=>n[data.tiles[tile(t)][0]]++);
 return n;
};
test('기동비용 반례의 대안 두 경로는 관측과 양 끝이 같고 실제로 통행 가능하다',()=>{
 for(const c of proof.cases){
  assert.deepEqual(c.observed,observations.find(r=>r.id===c.observationId).tiles);
  assert.deepEqual(c.observed[0],c.alternative[0]);
  assert.deepEqual(c.observed.at(-1),c.alternative.at(-1));
  for(const source of [c.observed,c.alternative]){
   const path=source.map(tile);
   const cities=[cityAt(data,path[0]),cityAt(data,path.at(-1))];
   assert.ok(path.every(t=>passable(data,t)&&!blocked.has(t)));
   assert.ok(path.every(t=>cityAt(data,t)===null||cities.includes(cityAt(data,t))));
   assert.ok(path.slice(1).every((t,i)=>distance(t,path[i])===1));
  }
 }
});
test('대안 경로의 지형 차이가 수상 비용의 서로 충돌하는 상한과 하한을 만든다',()=>{
 const diffs=proof.cases.map(c=>counts(c.observed).map((n,t)=>n-counts(c.alternative)[t]));
 const nonzero=diff=>Object.fromEntries(diff.map((n,t)=>[t,n]).filter(([,n])=>n));
 assert.deepEqual(nonzero(diffs[0]),{3:1,14:-1});
 assert.deepEqual(nonzero(diffs[1]),{2:2,3:-1,4:-1,14:1});
 for(const round of [Math.round,Math.floor,Math.ceil,v=>v]){
  const land=(m,t)=>round(costs[t]*21/m);
  const lower=land(21,3);
  const upper=land(30,4)+land(30,3)-2*land(30,2);
  assert.ok(lower>upper,`water cost requires ${lower} <= V <= ${upper}`);
 }
 // Published consumption values lead to the same conflict before rounding.
 assert.ok(3/21 > (3.75+3-2*1.5)/30);
});
test('역비례 모델의 장합 반례는 탐색 오차가 아니라 실제 더 낮은 비용의 대안이다',()=>{
 const c=proof.cases[1],step=t=>Math.round(costs[t]*(t===14||t===24?1:21/30));
 const observed=c.observed.map(tile),alternative=c.alternative.map(tile);
 assert.equal(sum(observed,step),156);
 assert.equal(sum(alternative,step),155);
 const predicted=search(observed[0],observed.at(-1),blocked,step);
 assert.deepEqual(predicted.map(xy),c.alternative);
});
