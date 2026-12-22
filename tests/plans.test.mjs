import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openWorld,cityAt,passable} from '../docs/js/world.mjs';
import {Pathfinder,distance} from '../docs/js/search.mjs';
import {Atlas} from '../docs/js/map.mjs';
import {createProfile,edgeCost,normalizeUnit} from '../docs/js/mobility.mjs';
import {replay} from '../docs/js/data.mjs';
import {savePlan,readPlan,regionOptions,layout,emptyBoard} from '../docs/js/plans.mjs';
import {compareRoutes,changeText} from '../docs/js/compare.mjs';

const read=file=>JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8'));
const raw=read('../docs/data/world.json'),world=openWorld(raw),data=world.data,finder=new Pathfinder(world);
const blank=()=>emptyBoard(openWorld(raw));
const current=(b,from=23037,to=22195,unit)=>finder.route(from,to,layout(b).plan,[...b.removedWalls],unit);
const lines=[{slot:3,from:23037,to:22195,unit:normalizeUnit()},{slot:1,from:22195,to:27251,unit:normalizeUnit({formation:7})}];
const save=board=>savePlan({board,lines,active:1,newUnit:lines[1].unit,baseline:null,showBaseline:true});

test('새 계획 시작 시 검증용 토성 0개, 38칸, 묶음 복원과 단일 되돌리기',()=>{
  const b=blank();
  assert.equal(b.history.length,0);
  assert.equal(current(b).tiles.length-1,38);
  assert.equal(b.free,2939);
  b.setReferenceWalls(true);
  assert.equal(current(b).tiles.length-1,39);
  assert.equal(b.free,2934);
  b.undo();
  assert.equal(b.removedWalls.size,5);
  const t=data.referenceWalls[1];
  b.add(t,9);
  const saved=layout(b);
  assert.throws(()=>b.setReferenceWalls(true),/이미 시설/);
  assert.deepEqual(layout(b),saved);
  b.undo();
  const region=data.tiles[t][1];
  for(let i=0;i<data.tiles.length&&b.usage[region]<data.areas[region].cap;i++){
    if(data.tiles[i][1]===region&&!data.referenceWalls.includes(i)&&!b.mask(i,9))b.add(i,9);
  }
  assert.throws(()=>b.setReferenceWalls(true),/한도/);
  assert.equal(b.removedWalls.size,5);
});

test('구버전과 v6의 부대·슬롯·기준 배치를 독립적으로 복원하고 잘못된 기준을 거절한다',()=>{
  const b=blank();
  b.add(22630,9);
  const pinned=layout(b);b.remove(22630);
  const p={...save(b),baseline:pinned,showBaseline:false};
  const restored=readPlan(data,JSON.parse(JSON.stringify(p)));
  assert.deepEqual(savePlan(restored),p);
  assert.equal(restored.board.history.length,0);
  assert.equal(restored.newUnit.formation,7);
  assert.equal(restored.baseline.plan.length,1);
  for(const bad of [{slots:[1,1]},{activeSlot:5},{baseline:{}},{baseline:{plan:[[23037,9]],removedWalls:[]}},
    {units:[]},{removedWalls:[8]},{showBaseline:'false'}])assert.throws(()=>readPlan(data,{...p,...bad}));
  for(const version of [2,3,4,5]){
    const legacy={...p,version,slots:undefined,activeSlot:undefined,removedWalls:[]};
    const restored=readPlan(data,legacy);
    assert.equal(current(restored.board).tiles.length-1,39);
    if(version===5)assert.equal(restored.active,1);
    assert.equal(restored.baseline,null);
  }
  const old=readPlan(data,{version:1,map:'ce-ko-1.0.2-gwangneung-v1',mode:'demo',route:'수춘 → 광릉',plan:[]});
  assert.equal(current(old.board).tiles.length-1,39);
});

test('함정 3,001회 교체는 한 칸으로 저장되고 마지막 교체를 되돌릴 수 있다',()=>{
  const b=blank();
  for(let i=0;i<3001;i++)b.add(22630,i%2?11:12);
  const p=save(b);
  assert.deepEqual(p.plan,[[22630,12]]);
  assert.equal(readPlan(data,p).board.kind[22630],12);
  assert.equal(b.free,2938);b.undo();assert.equal(b.kind[22630],11);
  b.add(22410,9);b.add(22630,5);
  assert.deepEqual(layout(b).plan,[[22410,9],[22630,5]]);
  assert.deepEqual(readPlan(data,save(b)).board.spacing,b.spacing);
});

test('시설 1,000개 순차 판정과 전체 재생의 소유·간격·사용량·슬롯 일치',()=>{
  const b=blank();
  for(let i=0;i<data.tiles.length&&b.plan.length<1000;i++){
    const kinds=b.constructionAt(i).allowed;
    if(kinds.length)b.add(i,kinds[i%kinds.length]);
  }
  assert.equal(b.plan.length,1000);
  const {plan,removedWalls}=layout(b),c=replay(data,plan,removedWalls);
  c.rebuild();
  for(const k of ['kind','owner','usage','existingUsage','spacing','free'])assert.deepEqual(b[k],c[k],k);
  for(let i=0;i<data.tiles.length;i+=23)assert.deepEqual(b.constructionAt(i),c.constructionAt(i));
});

test('광릉→건업 철쇄 1개로 32칸을 유지하는 세 칸 우회와 차단·재개를 비교한다',()=>{
  const b=blank(),go=()=>current(b,22195,27251,{policyLevel:3});
  const a=go();b.add(25936,16);
  const c=go(),diff=compareRoutes(a,c);
  assert.equal(a.tiles.length-1,32);
  assert.deepEqual(diff,{status:'changed',delta:0,added:3,removed:3});
  assert.match(changeText(diff),/새로 통과 3칸/);
  assert.equal(compareRoutes(a,null).status,'blocked');
  assert.equal(compareRoutes(null,c).status,'opened');
  assert.equal(compareRoutes(null,null).status,'unreachable');
  assert.equal(compareRoutes(a,a).status,'same');
});

test('동명 지역 7쌍을 포함한 343개 지역의 검색 항목이 모두 구분된다',()=>{
  const rows=regionOptions(data);
  assert.equal(new Set(rows.map(r=>r.label)).size,343);
  assert.equal(rows.filter(r=>r.name!==r.label).length,14);
  assert.deepEqual(rows.filter(r=>r.name==='장사').map(r=>r.label),['장사 · 지역 (116, 93)','장사 · 도시 (128, 173)']);
});

test('빈 지도의 전국 2,550개 방향별 경로와 PC·모바일 전체 경로 맞춤',()=>{
  const b=blank(),profile=createProfile(),blocks=finder.blocks([],data.referenceWalls);
  let pairs=0;
  for(const from of data.cities)for(const to of data.cities){
    if(from===to)continue;
    const s=from.center,t=to.center;
    const {tiles,cost}=finder.search(s,t,blocks,profile);
    assert.equal(tiles[0],s);assert.equal(tiles.at(-1),t);
    assert.equal(new Set(tiles).size,tiles.length);
    assert.equal(cost,tiles.slice(0,-1).reduce((sum,u)=>sum+edgeCost(profile.terrain[data.tiles[u][0]]),0));
    assert.ok(tiles.every((u,i)=>passable(data,u)&&!blocks.has(u)&&[s,t,null].includes(cityAt(data,u))&&(!i||distance(tiles[i-1],u)===1)));
    for(const [w,h] of [[904,583],[363,445]]){
      const a=Object.assign(Object.create(Atlas.prototype),{c:{clientWidth:w,clientHeight:h},state:()=>({board:b}),render(){}});
      a.fit(tiles,true);
      for(const u of tiles){
        const [x,y]=a.pixel(u);
        assert.ok(x>=40&&x<=w-40&&y>=48&&y<=h-48);
      }
    }
    pairs++;
  }
  assert.equal(pairs,2550);
});

const extra=read('./support/ce-layout-checks.json'),settings=read('./support/native-units.json');
const wuyi=read('../planning/field-layouts/wuyi-only.json').plan;
test('추가 CE 원본 재생 56건에서 전체 경로와 비용 일치, 검증용 토성 제거 14건 포함',()=>{
  assert.equal(extra.length,56);
  assert.equal(extra.filter(r=>r.layout.endsWith('-cleared')).length,14);
  const keys=new Set();
  for(const r of extra){
    const s=r.tiles[0],t=r.tiles.at(-1),unit=settings[r.suite][r.profile];
    const plan=r.layout.startsWith('wuyi')?wuyi:[],removed=r.layout.endsWith('-cleared')?data.referenceWalls:[];
    const key=[r.suite,r.profile,r.layout,s,t].join('/');
    assert.ok(unit&&!keys.has(key));keys.add(key);
    assert.deepEqual(finder.route(s,t,plan,removed,unit),{tiles:r.tiles,cost:r.cost},key);
  }
});

test('만총 방원 Lv5 조건에서 과거 우이 건설 전후와 두 수역 사진의 전체 타일을 재현한다',()=>{
  const photos=read('./support/wuyi-game-observations.json');
  for(const observation of [photos.before,photos.after,...photos.riverTargets]){
    const tiles=observation.tiles.map(([x,y])=>y*220+x);
    const group=observation===photos.before?'reference-cleared':'wuyi-cleared';
    const row=extra.find(r=>r.profile==='842-4'&&r.layout===group&&r.tiles.at(-1)===tiles.at(-1));
    assert.deepEqual(row.tiles,tiles);
  }
});
