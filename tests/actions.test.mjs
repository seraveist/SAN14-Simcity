import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {choices,activate,removeLine,recoverLine} from '../docs/js/actions.mjs';
import {openWorld,colors} from '../docs/js/world.mjs';
import {emptyBoard,layout} from '../docs/js/plans.mjs';
import {normalizeUnit} from '../docs/js/mobility.mjs';

const source=JSON.parse(readFileSync(new URL('../docs/data/world.json',import.meta.url)));
const newBoard=()=>emptyBoard(openWorld(source));

test('빈 배치 초기화는 이력에 남지 않고 초기화 전의 교체와 거리 제한도 되돌린다',()=>{
  const board=newBoard();
  assert.equal(board.resetPlacements(),false);
  assert.equal(board.history.length,0);
  board.add(22630,11);
  board.add(22630,10);
  board.add(36202,15);
  const before=layout(board),usage=board.usage.slice();
  assert.deepEqual(choices(board,36203),[17]);
  assert.equal(board.resetPlacements(),true);
  assert.deepEqual(layout(board),layout(newBoard()));
  assert.deepEqual(choices(board,36203),[15,17]);
  assert.equal(board.resetPlacements(),false);
  board.add(22630,9);
  board.undo();
  board.undo();
  assert.deepEqual(layout(board),before);
  assert.deepEqual(board.usage,usage);
  assert.deepEqual(choices(board,36203),[17]);
  board.undo();
  board.undo();
  assert.equal(board.kind[22630],11);
});

test('이전 파일의 토성과 사용자 시설을 함께 비우고 한 번에 복구한다',()=>{
  const board=openWorld(source);
  const [tile,other]=source.referenceWalls;
  board.remove(tile);
  board.add(22630,9);
  const before=layout(board);
  assert.equal(board.resetPlacements(),true);
  assert.deepEqual(layout(board),layout(newBoard()));
  assert.equal(board.kind[other],0);
  board.undo();
  assert.deepEqual(layout(board),before);
  assert.equal(board.kind[other],9);
  assert.equal(board.kind[tile],0);
  board.undo();
  board.undo();
  assert.equal(board.kind[tile],9);
  assert.equal(board.kind[22630],0);
});

test('시설의 교체 후보에서 같은 종류만 제외하고 원래 건설 판정은 유지한다',()=>{
  const board=newBoard();
  for(const [tile,kinds] of [[22630,[11,12,14]],[25936,[13]],[36202,[17]]]){
    for(const kind of kinds){
      board.add(tile,kind);
      const original=board.constructionAt(tile).allowed;
      assert.ok(original.includes(kind));
      assert.deepEqual(choices(board,tile),original.filter(k=>k!==kind));
      assert.ok(!choices(board,tile).includes(kind));
      assert.equal(board.history.length,1);
      board.undo();
    }
  }
});
test('망대 거리 제한 시 낙석만 남고 시설 취소로 복원된다',()=>{
  const board=newBoard();
  assert.deepEqual(choices(board,36203),[15,17]);
  board.add(36202,15);
  assert.deepEqual(choices(board,36203),[17]);
  board.undo();
  assert.deepEqual(choices(board,36203),[15,17]);
});
function stateForTest(){
  const unit=normalizeUnit();
  const lines=colors.map((color,slot)=>({color,slot,from:slot,to:slot+100,unit:normalizeUnit({...unit,formation:slot===2?7:4}),result:{tiles:[1,2]}}));
  return {lines,active:2,board:newBoard(),newUnit:lines[2].unit,origin:3};
}
test('다른 경로를 보면 이전 목표 지정이 끝난다',()=>{
  const state=stateForTest();
  activate(state,state.lines[1]);
  assert.equal(state.origin,null);
  assert.equal(state.active,1);
  assert.equal(state.newUnit.formation,4);
});
test('삭제한 경로의 순서·색·부대만 복구하고 그동안 편집한 시설과 이력은 유지한다',()=>{
  const state=stateForTest(),old=state.lines[2];
  removeLine(state,old);
  assert.equal(state.lines.length,4);
  assert.equal(state.origin,null);
  state.board.add(22630,9);
  const restored=recoverLine(state);
  assert.equal(state.lines[2],restored);
  assert.deepEqual(state.lines.map(l=>l.slot),[0,1,2,3,4]);
  assert.equal(restored.color,old.color);
  assert.deepEqual(restored.unit,old.unit);
  assert.equal(restored.result,undefined);
  assert.equal(state.active,2);
  assert.equal(state.newUnit.formation,7);
  assert.equal(state.board.history.length,1);
  assert.equal(state.board.kind[22630],9);
  assert.equal(recoverLine(state),null);
});
test('다른 경로 삭제와 복구는 현재 선택을 유지하고 마지막 한 경로도 복구한다',()=>{
  const state=stateForTest();
  removeLine(state,state.lines[0]);recoverLine(state);
  assert.equal(state.active,2);
  while(state.lines.length)removeLine(state,state.lines[0]);
  assert.equal(state.active,-1);
  recoverLine(state);
  assert.equal(state.active,4);
  assert.equal(state.lines.length,1);
});
