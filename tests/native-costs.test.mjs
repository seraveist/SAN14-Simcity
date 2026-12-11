import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {nativeSearch,heuristicFactor} from './support/native-cost-search.mjs';
import {finder,data} from './route-conditions.mjs';
import {Pathfinder,distance} from '../docs/js/search.mjs';
import {cityAt} from '../docs/js/world.mjs';
import {createProfile} from '../docs/js/mobility.mjs';

const read=file=>JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8'));
const legacy=read('./support/ce-native-legacy.json'), wuyi=read('./support/ce-native-wuyi.json');
const settings=read('./support/native-units.json');
for(const suite of [legacy,wuyi]){
  for(const row of suite.cases){
    test('원본 비용과 경로 전체 일치 '+row.id,()=>{
      const input=suite.profiles[row.profile];
      assert.equal(heuristicFactor(input),input.heuristic);
      const actual=nativeSearch(finder,input,row.native.tiles[0],row.native.tiles.at(-1),finder.blocks(row.plan));
      assert.deepEqual(actual,{tiles:row.native.tiles,cost:row.native.cost});
      const unit=settings[suite.suite][row.profile],calculated=createProfile(unit);
      assert.equal(calculated.baseSpeed,input.baseSpeed);
      for(const [id,value] of Object.entries(input.terrain))assert.deepEqual(calculated.terrain[id],{raw:value.raw,speed:value.speed});
      assert.deepEqual(finder.route(row.native.tiles[0],row.native.tiles.at(-1),row.plan,[],unit),actual);
    });
  }
}

test('실제 열린 장합 출진 화면과 원본 재생이 18칸·12일로 일치하며 과거 19칸 기록을 보존',()=>{
  const live=read('./support/ce-live-zhanghe-preview.json').panels[0];
  const row=wuyi.cases.find(r=>r.id==='wuyi-trait-free-110343');
  const old=read('./support/wuyi-trait-free-comparison.json').observations.find(r=>r.id===row.id);
  assert.deepEqual(live.units,[{type:0,officer:618,troops:1000,formation:7,ship:12,selected:1,days:12}]);
  assert.deepEqual(live.legs,[{tiles:row.native.tiles,cost:139}]);
  assert.equal(live.legs[0].tiles.length-1,18);
  assert.equal(row.native.days,live.units[0].days);
  assert.equal(row.historicalMatch,false);assert.equal(old.moves,19);
  assert.deepEqual(row.observed,old.tiles.map(([x,y])=>y*220+x));
  assert.equal(wuyi.cases.filter(r=>r.identity!=='context'&&r.historicalMatch).length,8);
  assert.equal(legacy.cases.filter(r=>r.historicalMatch).length,21);
  assert.deepEqual(legacy.codeDigests64,wuyi.codeDigests64);
});

test('측정 부대 입력을 같은 지형에 옮겨도 좌표와 도시 여부에 무관하게 경로가 같다',()=>{
  const start=18225,goal=20647;
  const axialY=t=>Math.floor(t/220)-Math.ceil((t%220)/2);
  for(const profile of Object.values(wuyi.profiles)){
    const layout=read('../planning/field-layouts/wuyi-only.json');
    const expected=nativeSearch(finder,profile,start,goal,finder.blocks(layout.plan));
    for(const target of [23037,22195,13260,13261]){
      for(const keepCity of [true,false]){
        const dx=target%220-start%220,dz=axialY(target)-axialY(start);
        const translate=t=>{const x=t%220+dx;return (axialY(t)+dz+Math.ceil(x/2))*220+x;};
        const tiles=Array.from({length:48400},()=>[0,0,0,0,0,0]),inverse=new Map();
        for(const [t,cell] of data.tiles.entries()){
          if(distance(t,start)>24)continue;
          const moved=translate(t);tiles[moved]=cell.slice();inverse.set(moved,t);
          if(!keepCity&&cityAt(data,t)===start)tiles[moved][3]=0;
        }
        const movedData={...data,tiles,areas:data.areas.map(a=>({...a,center:translate(a.center)}))};
        const movedFinder=new Pathfinder({data:movedData});
        const plan=layout.plan.map(([t,k])=>[translate(t),k]);
        const actual=nativeSearch(movedFinder,profile,target,translate(goal),movedFinder.blocks(plan));
        assert.deepEqual(actual.tiles.map(t=>inverse.get(t)),expected.tiles);
        assert.equal(actual.cost,expected.cost);
      }
    }
  }
});
