import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {comparisonLayout,routeSummary} from '../docs/js/comparison-view.mjs';
import {compareRoutes} from '../docs/js/compare.mjs';
import {layout,emptyBoard} from '../docs/js/plans.mjs';
import {openWorld} from '../docs/js/world.mjs';

const world=JSON.parse(readFileSync(new URL('../docs/data/world.json',import.meta.url)));
const board=()=>emptyBoard(openWorld(world));
const view=(b,p=null)=>comparisonLayout(b,layout(b),p);
const path=(...tiles)=>({tiles});
function summarize(context,baseline,result,blocked='목표에 시설'){
  return routeSummary({baseline,result,blocked,change:compareRoutes(baseline,result)},context);
}
test('시설도 경로도 없는 첫 화면과 구버전의 빈 고정 배치는 비교 설정을 감춘다',()=>{
  const b=board(),old=layout(b);
  assert.equal(view(b,old).pinned,false);
  assert.equal(summarize(view(b,old),path(1,2),path(1,2)).visible,false);
  b.add(22630,9);
  assert.equal(routeSummary(null,view(b)).visible,false);
  assert.equal(view(b,old).pinned,false);
  assert.equal(summarize(view(b,old),path(1,2),path(1,2)).visible,true);
});
test('같은 위치에 같은 종류가 있을 때만 동일 배치로 판정하고 경로가 같은 경우와 구별한다',()=>{
  const b=board();
  b.add(22630,11);
  const pin=layout(b);
  assert.equal(view(b,pin).identical,true);
  b.add(22630,10);
  assert.equal(view(b,pin).identical,false);
  assert.equal(view(b,pin).count,1);
  assert.match(summarize(view(b,pin),path(1,2),path(1,2)).note,/경로 변화 없음/);
  b.undo();
  assert.match(summarize(view(b,pin),path(1,2),path(1,2)).note,/현재 배치가 같습니다/);
});
test('이전 저장본의 토성, 재설치한 토성과 혼합 시설을 중복 없이 집계한다',()=>{
  const b=openWorld(world),pin=layout(b);
  assert.equal(view(b,pin).title,'비교용 배치 · 토성 5개');
  const tile=world.referenceWalls[0];
  b.remove(tile);
  assert.equal(view(b,pin).identical,false);
  b.add(tile,9);
  assert.equal(view(b,pin).identical,true);
  assert.equal(view(b,pin).count,5);
  b.add(25936,16);
  const mixed=layout(b);
  assert.equal(view(b,mixed).title,'비교용 배치 · 시설 6개');
  b.resetPlacements();
  assert.equal(view(b,mixed).count,0);
  assert.equal(view(b,mixed).pinned,true);
  assert.equal(view(b,mixed).identical,false);
});
test('거리 변화는 새로 지나는 칸 수와 분리하고 같은 거리의 우회는 통과 타일을 표시한다',()=>{
  const b=board();
  b.add(22630,9);
  const a=path(1,2,3),context=view(b);
  const longer=summarize(context,a,path(1,4,5,3));
  assert.equal(longer.note,'시설 없음 2칸 → 현재 3칸');
  assert.match(longer.detail,/새로 지나는 타일 2칸/);
  assert.equal(longer.dashes,true);
  const moved=summarize(context,a,path(1,4,3));
  assert.equal(moved.note,'2칸 유지 · 새로 지나는 타일 1칸');
  assert.equal(moved.detail,'');
  assert.equal(moved.dashes,true);
  assert.match(summarize(context,path(1,2,3,4),path(1,3,2,4)).note,/통과 순서 변경/);
});
test('점선은 실제로 그릴 수 있는 비교 경로가 다를 때만 제공하고 차단 사유는 유지한다',()=>{
  const b=board();
  b.add(22630,9);
  const pin=layout(b);
  b.resetPlacements();
  const context=view(b,pin),a=path(1,2,3);
  const blocked=summarize(context,a,null);
  assert.equal(blocked.dashes,true);
  assert.match(blocked.note,/목표에 시설/);
  assert.equal(blocked.label,'고정한 배치의 경로');
  const opened=summarize(context,null,a);
  assert.equal(opened.dashes,false);
  assert.match(opened.note,/도달 불가 → 현재 2칸/);
  assert.equal(summarize(context,null,null).dashes,false);
  assert.equal(summarize(context,a,a).dashes,false);
  assert.equal(routeSummary({pending:true},context).dashes,false);
  assert.equal(routeSummary({error:'오류'},context).note,'경로 계산 실패');
});
