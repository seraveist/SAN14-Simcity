import './route-invariance.mjs';
import './field-layouts.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {Board} from '../docs/js/board.mjs';
import {exampleBoard,entries,matchCase,replay,reasons} from '../docs/js/data.mjs';
import {loadFixture,route} from './support/route.mjs';
import {openWorld,validateRoutes,cityAt} from '../docs/js/world.mjs';
import {Pathfinder,distance} from '../docs/js/search.mjs';
import {Atlas} from '../docs/js/map.mjs';
import {createProfile} from '../docs/js/mobility.mjs';
const json=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const ref=json('./reference.json'), catalog=json('./support/routes.json'), demo=json('./support/demo.json');
const world=openWorld(json('../docs/data/world.json'));
const finder=new Pathfinder(world);
test('공개 지도에 전국 도시와 지역을 불러온다',()=>{
  assert.equal(world.data.cities.length,51);assert.equal(world.data.tiles.length,48400);
  assert.equal(world.data.areas.filter(a=>a.valid).length,343);
});
for(const r of [...ref.cases,...catalog.checks]){
  test('공통 탐색으로 CE 경로 대조 '+(r.name??r.tiles.at(-1)),()=>{
    const s=r.tiles[0],d=r.tiles.at(-1);
    // Recorded units: old Ravi policy Lv3, old Xiahou Yuan policy Lv2.
    const unit={formation:6,ship:12,policyLevel:s===22195?3:2};
    const actual=finder.search(s,d,finder.blocks(r.plan),createProfile(unit));
    assert.deepEqual(actual.tiles,r.tiles);
    assert.deepEqual(finder.route(s,d,r.plan,[],unit),actual);
  });
}
test('모든 도시에서 임의 타일 이동 및 도시 다섯 쌍의 공유 시설 재탐색',()=>{
  for(const city of world.data.cities){
    const dest=finder.edges[city.center][0],r=finder.route(city.center,dest,[]);
    assert.deepEqual(r.tiles,[city.center,dest]);
  }
  const pairs=[[23037,22195],[22195,27251],[31691,15468],[2841,11373],[32935,21899]];
  assert.deepEqual(validateRoutes(world.data,pairs),pairs);
  assert.throws(()=>validateRoutes(world.data,[...pairs,[22195,23290]]));assert.throws(()=>validateRoutes(world.data,[[1,100]]));
  assert.throws(()=>validateRoutes(world.data,[pairs[0],pairs[0]]));assert.throws(()=>validateRoutes(world.data,[[22195,22195]]));
  const routes=pairs.map(([a,b])=>finder.route(a,b,[]));
  const tile=routes[2].tiles.find(t=>cityAt(world.data,t)===null && !world.mask(t,9));
  const plan=[[tile,9]];
  assert.ok(routes[2].tiles.includes(tile));assert.ok(tile);
  const again=pairs.map(([a,b])=>finder.route(a,b,plan));
  for(const [i,r] of again.entries()){
    assert.ok(r);assert.equal(r.tiles[0],pairs[i][0]);assert.equal(r.tiles.at(-1),pairs[i][1]);
    assert.ok(!r.tiles.includes(tile));assert.ok(r.tiles.slice(1).every((t,j)=>distance(t,r.tiles[j])===1));
    if(!routes[i].tiles.includes(tile))assert.deepEqual(r.tiles,routes[i].tiles);
  }
  assert.deepEqual(finder.route(...pairs[2],[]),routes[2]);
  assert.deepEqual(world.data.builders.map(b=>b.name),['플레이어']);
  const legacy=replay(world.data,[[tile,9,51]]);
  assert.deepEqual(entries(legacy),plan);
  assert.deepEqual(finder.route(...pairs[2],entries(legacy)),again[2]);
  assert.equal(finder.route(31691,tile,plan),null);
});
test('해염 숲과 강도 망루 인접 칸의 건설 목록·간격·한도 표시가 실제 배치와 일치한다',()=>{
  const b=replay(world.data,[]);
  const near=22629,area=b.data.tiles[near][1];
  const forest=142*220+205;
  assert.deepEqual(b.constructionAt(forest),{allowed:[],restriction:'terrain'});
  assert.ok(b.constructionAt(near).allowed.includes(5));
  b.add(22630,5);
  assert.deepEqual(b.constructionAt(near),{allowed:[9,10,11,12,14],restriction:'partial'});
  assert.match(reasons(b,near,5,0).join(' '),/망루.*칸 이내 제한/);
  assert.deepEqual(reasons(b,near,9,0),[]);
  assert.ok(reasons(b,near,16,0).some(reason=>reason.includes('건설 불가')));
  for(let tile=0;tile<b.data.tiles.length&&b.usage[area]<b.data.areas[area].cap;tile++){
    if(tile!==near&&b.data.tiles[tile][1]===area&&!b.mask(tile,9))b.add(tile,9);
  }
  assert.equal(b.usage[area],b.data.areas[area].cap);
  assert.deepEqual(b.constructionAt(near),{allowed:[],restriction:'cap'});
  for(let kind=3;kind<=17;kind++){
    assert.ok(reasons(b,near,kind,0).some(reason=>reason.includes('지역 한도')));
    assert.throws(()=>b.add(near,kind));
  }
});
test('하비·우이 경계의 부분 제한, 지역 한도, 원래부터 건설 불가능한 칸을 구분한다',()=>{
  const b=replay(world.data,[]),tower=19104,camp=19327,selected=18888;
  const area=b.data.tiles[selected][1],neighbor=b.data.tiles[camp][1];
  assert.equal(b.constructionAt(selected).restriction,null);
  b.add(tower,5);b.add(camp,3);
  assert.equal(b.data.areas[area].name,'하비');
  assert.equal(b.data.areas[neighbor].name,'우이');
  assert.deepEqual([b.usage[area],b.data.areas[area].cap,b.usage[neighbor],b.data.areas[neighbor].cap],[1,18,1,8]);
  const partial={allowed:[9,10,11,12,14],restriction:'partial'};
  assert.deepEqual(b.constructionAt(selected),partial);
  assert.deepEqual(b.constructionAt(18886),{allowed:[],restriction:'other'}); // City spacing blocks everything.
  const forest=b.data.tiles.findIndex(([terrain,id])=>id===area&&terrain===5);
  assert.ok(forest>=0);
  for(let t=0;t<b.data.tiles.length&&b.usage[area]<18;t++){
    if(t!==selected&&b.data.tiles[t][1]===area&&!b.mask(t,9))b.add(t,9);
  }
  assert.deepEqual(b.constructionAt(selected),{allowed:[],restriction:'cap'});
  assert.deepEqual(b.constructionAt(forest),{allowed:[],restriction:'terrain'});
  for(const t of [tower,18886])assert.deepEqual(b.constructionAt(t),{allowed:[],restriction:'other'});
  b.undo();assert.deepEqual(b.constructionAt(selected),partial);
});
test('지형에 원래 허용된 시설과 실제 건설 판정이 전국 타일에서 일치한다',()=>{
  const d=world.data;
  for(let t=0;t<d.tiles.length;t++){
    const [terrain,area]=d.tiles[t];
    if(!area)continue;
    const candidates=[],allowed=[];
    for(let k=3;k<=17;k++){
      if(d.facilities[k].terrain.includes(terrain))candidates.push(k);
      if(!world.mask(t,k))allowed.push(k);
    }
    const actual=world.constructionAt(t);
    assert.deepEqual(actual.allowed,allowed);
    assert.equal(actual.restriction==='terrain',!candidates.length);
    assert.equal(actual.restriction==='partial',allowed.length>0&&allowed.length<candidates.length);
  }
  for(const [terrain,allowed] of [[8,[15,17]],[9,[15,17]],[14,[13,16]],[4,[]],[10,[]],[11,[]]]){
    const t=d.tiles.findIndex((v,i)=>v[0]===terrain&&v[1]&&!v[5]&&!world.kind[i]&&!world.spacing[i]);
    assert.deepEqual(world.constructionAt(t),{allowed,restriction:allowed.length?null:'terrain'});
  }
});
test('일반 출발 타일과 성곽 출발 타일을 그대로 계산하고 막힌 출발 타일을 판정한다',()=>{
  const start=22630, end=22410;
  assert.deepEqual(validateRoutes(world.data,[[start,end]]),[[start,end]]);
  assert.deepEqual(finder.route(start,end,[]).tiles,[start,end]);
  assert.equal(finder.route(start,end,[[start,9]]),null);
  const rampart=world.data.tiles.findIndex((cell,t)=>cityAt(world.data,t)===23037&&t!==23037);
  assert.equal(finder.route(rampart,22195,[]).tiles[0],rampart);
});
test('기존 예제 자료의 시설 배치와 저장된 경로 기록을 대조한다',()=>{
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
test('임의 타일 삭제 후 지역 수량과 경로를 갱신하고 되돌리면 원래 배치 순서로 복원한다',()=>{
  const original=[[22410,9],[22630,9],[22850,9]];
  const board=replay(world.data,original);
  const selected=22630, region=world.data.tiles[selected][1], usage=board.usage[region];
  assert.equal(board.remove(world.data.cities[0].center),false);
  assert.equal(board.remove(selected),true);
  assert.equal(board.remove(selected),false);
  assert.equal(board.usage[region],usage-1);
  assert.equal(board.mask(selected,9),0);
  const remaining=[original[0],original[2]];
  assert.deepEqual(entries(board),remaining);
  assert.deepEqual(entries(replay(world.data,entries(board))),remaining);
  const calculate=()=>finder.route(23037,22195,entries(board));
  assert.ok(calculate().tiles.includes(selected));
  board.undo();
  assert.deepEqual(entries(board),original);
  assert.equal(board.usage[region],usage);
  assert.deepEqual(calculate().tiles,ref.cases.find(c=>c.name==='토성 3개').tiles);
  board.undo();
  assert.deepEqual(entries(board),original.slice(0,2));
});
test('교체된 함정 타일을 삭제하고 되돌리면 중간에 배치한 다른 시설도 순서를 유지한다',()=>{
  const tile=22630, region=world.data.tiles[tile][1];
  const original=[[tile,11],[22410,9],[tile,5]];
  const board=replay(world.data,original);
  const spacing=board.spacing.slice();
  board.remove(tile);
  assert.deepEqual(entries(board),[original[1]]);
  assert.equal(board.usage[region],board.baseUsage[region]);
  assert.deepEqual(board.spacing,world.spacing);
  board.add(tile,9);
  board.undo();
  board.undo();
  assert.deepEqual(entries(board),original);
  assert.equal(board.kind[tile],5);
  assert.deepEqual(board.spacing,spacing);
});
test('기본 토성 삭제·재배치·복원과 구버전 저장 호환',()=>{
  for(const tile of world.data.referenceWalls){
    const b=replay(world.data,[]),from=23037,area=b.data.tiles[tile][1];
    assert.equal(finder.route(from,tile,[]),null);
    assert.equal(b.remove(tile),true);
    assert.equal(b.remove(tile),false);
    assert.equal(b.kind[tile],0);
    assert.equal(b.usage[area],b.baseUsage[area]-1);
    const removed=[...b.removedWalls];
    assert.ok(finder.route(from,tile,[],removed)?.tiles.includes(tile));
    assert.ok(finder.route(23037,22195,[],removed));
    const loaded=replay(world.data,entries(b),removed);
    assert.equal(loaded.kind[tile],0);
    if(!loaded.mask(tile,9)){
      loaded.add(tile,9);
      assert.equal(finder.route(from,tile,entries(loaded),removed),null);
      assert.equal(replay(world.data,entries(loaded),removed).kind[tile],9);
      loaded.undo();
    }
    loaded.undo();
    assert.equal(loaded.kind[tile],9);assert.equal(loaded.usage[area],b.baseUsage[area]);
    assert.throws(()=>replay(world.data,[],[tile,tile]));
  }
  assert.throws(()=>replay(world.data,[],[world.data.cities[0].center]));
  const saved=[[22630,5,3],[22629,9,51]];
  const restored=replay(world.data,saved,[22180]);
  assert.deepEqual(entries(restored),[[22630,5],[22629,9]]);
  assert.deepEqual([...restored.removedWalls],[22180]);
  assert.deepEqual(restored.plan.map(p=>p.who),[0,0]);
  assert.throws(()=>replay(world.data,[[22630,5,52]]));
});
test('시설 위에 도시 이름이 겹쳐도 시설 타일을 선택한다',()=>{
  const tile=world.data.referenceWalls[0], city=world.data.cities[0].center;
  const atlas=Object.create(Atlas.prototype);
  atlas.s=3;atlas.state=()=>({board:world});atlas.at=()=>tile;atlas.hitLabels=[[0,0,40,20,city]];
  assert.equal(atlas.pickAt(10,10),tile);
  atlas.at=()=>null;atlas.markers=[[tile,10,10,6]];
  assert.equal(atlas.pickAt(13,10),tile);
  assert.equal(atlas.pickAt(24,10),city);
  atlas.s=22;atlas.at=()=>18888;
  assert.equal(atlas.pickAt(13,10),18888);assert.equal(atlas.pickAt(24,10),18888);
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
  const engine=await createRequire(import.meta.url)('./support/unicorn_x86.js')();
  const board=JSON.parse(gunzipSync(readFileSync(source))),fixture=loadFixture(gunzipSync(readFileSync(process.env.SAN14_PREVIEW)));
  for(const expected of ref.cases){
    const b=replay(board,expected.plan),actual=route(engine,fixture,ref.units[expected.route],b.plan);
    assert.deepEqual(actual.tiles,expected.tiles,expected.name);assert.equal(actual.days,expected.days);
  }
});
