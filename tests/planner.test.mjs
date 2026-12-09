import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {Board} from '../docs/js/board.mjs';
import {exampleBoard,entries,matchCase,replay} from '../docs/js/data.mjs';
import {loadFixture,route} from '../docs/js/route.mjs';
const json=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const ref=json('./reference.json'), catalog=json('../docs/data/routes.json'), demo=json('../docs/data/demo.json');
test('모든 공개 예제의 시설을 놓을 수 있고 검산된 전체 경로를 표시한다',()=>{
  for(const c of ref.cases){
    const b=exampleBoard(demo);
    for(const p of c.plan)b.add(...p);
    const hit=matchCase(catalog.cases,c.route,entries(b));
    assert.deepEqual(hit.tiles,c.tiles,c.name);assert.equal(hit.days,c.days);
    assert.equal(hit.tiles[0],ref.units[c.route][1]);assert.equal(hit.tiles.at(-1),ref.units[c.route][2]);
  }
});
test('강도의 망루는 광릉의 인접 군사시설만 막고 취소하면 원상 복원',()=>{
  const b=exampleBoard(demo),center=22630,next=22629;
  assert.equal(b.mask(next,5,0),0);b.add(center,5,0);
  assert.ok(b.mask(next,5,0)&256);assert.equal(b.mask(next,9,0),0);
  assert.equal(b.usage[74],b.baseUsage[74]+1);assert.equal(b.usage[71],b.baseUsage[71]);
  b.undo();assert.equal(b.mask(next,5,0),0);
});
test('예제 밖의 조합은 예제 경로를 재활용하지 않고 저장 배치를 검증한다',()=>{
  const b=exampleBoard(demo);const p=[[22630,9,0],[22410,9,0]];
  assert.deepEqual(entries(replay(b.data,p)),p);assert.equal(matchCase(catalog.cases,'수춘 → 광릉',p),undefined);
  assert.throws(()=>replay(b.data,[p[0],p[0]]));assert.throws(()=>replay(b.data,[[48400,9,0]]));
});
const source=process.env.SAN14_BOARD;
test('원본 지도 6,534,000개 건설 사유 비트 조합 일치',{skip:!source},()=>{
  const data=JSON.parse(gunzipSync(readFileSync(source)));
  for(const state of ref.masks){
    const b=new Board(data);for(const p of state.plan)b.add(...p);
    const buf=Buffer.alloc(state.checks*2);let i=0;
    for(let w=0;w<data.builders.length;w++)for(let k=3;k<=17;k++)for(let t=0;t<data.tiles.length;t++)buf.writeUInt16LE(b.mask(t,k,w),2*i++);
    assert.equal(createHash('sha256').update(buf).digest('hex'),state.digest);
  }
});
test('웹 엔진이 출진 경로 전체와 소요일을 재현한다',{skip:!source||!process.env.SAN14_PREVIEW},async()=>{
  const engine=await createRequire(import.meta.url)('../docs/vendor/unicorn_x86.js')();
  const board=JSON.parse(gunzipSync(readFileSync(source))),fixture=loadFixture(gunzipSync(readFileSync(process.env.SAN14_PREVIEW)));
  for(const expected of ref.cases){
    const b=replay(board,expected.plan),actual=route(engine,fixture,ref.units[expected.route],b.plan);
    assert.deepEqual(actual.tiles,expected.tiles,expected.name);assert.equal(actual.days,expected.days);
  }
});
