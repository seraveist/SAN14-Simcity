import {Board} from './board.mjs?v=14';

export const W=220, size=W*W;
export const byId=id=>document.getElementById(id);
export const tileXY=t=>[t%W,Math.floor(t/W)];

export function exampleBoard(example) {
  const [x0,y0,x1,y1]=example.bounds;
  const areas=Array.from({length:501},()=>({name:'지도 밖',center:0,cap:0,valid:false}));
  for(const [key,a] of Object.entries(example.areas))areas[Number(key)]={...a,valid:true};
  const tiles=Array.from({length:size},()=>[0,0,0,0,0,1]);
  let cursor=0;
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
    const [terrain,area]=example.cells[cursor++],t=y*W+x;
    // Fixed example ownership. A connected local board supplies its own forces and objects.
    const force=x<177 ? 1 : y>=113 ? 3 : 45;
    tiles[t]=[terrain,area,force,terrain===16?1:terrain===17?2:0,force,0];
  }
  const builders=[['라비','광릉',45,[3,5,9,10,11,14]],['하후연','수춘',1,[3,4,5,6,7,9,10,11,14,16,17]],
    ['여범','건업',3,[3,5,9,10,11,14,16,17]]].map(([name,city,force,ids])=>({
    name,city,force,relations:Array.from({length:256},(_,i)=>i!==force),allowed:Array.from({length:18},(_,i)=>ids.includes(i))
  }));
  return new Board({areas,tiles,builders,facilities:example.facilities,terrain_names:example.terrain,bounds:example.bounds});
}

export function replay(data,entries,removedWalls=[]) {
  if(!Array.isArray(entries)||entries.length>3000)throw new Error('배치 개수가 올바르지 않습니다.');
  const b=new Board(data);
  if(!Array.isArray(removedWalls)||removedWalls.length>(data.referenceWalls?.length??0))
    throw new Error('삭제한 기본 토성 목록이 올바르지 않습니다.');
  for(const tile of removedWalls){
    if(!Number.isInteger(tile)||!data.referenceWalls.includes(tile)||b.removedWalls.has(tile))
      throw new Error('삭제한 기본 토성 좌표를 확인하세요.');
    b.removedWalls.add(tile);
    b.history.push({type:'removeWall',tile});
  }
  if(removedWalls.length)b.rebuild();
  entries.forEach((p,i)=>{
    const invalid=()=>new Error((i+1)+'번째 시설을 배치할 수 없습니다.');
    if(!Array.isArray(p)||!p.every(Number.isInteger))throw invalid();
    const [tile,kind,owner]=p;
    // Older public plans stored one of the city builders or the common defender.
    const ownerCount=data.publicWorld?data.cities.length+1:data.builders.length;
    if(!(data.publicWorld && p.length===2) && !(p.length===3 && owner>=0 && owner<ownerCount))throw invalid();
    if(tile<0||tile>=size||kind<3||kind>17)throw invalid();
    const who=data.publicWorld?0:owner;
    try{b.add(tile,kind,who);}catch{throw invalid();}
  });
  return b;
}
export const entries=b=>b.plan.map(({tile,kind,who})=>b.data.publicWorld?[tile,kind]:[tile,kind,who]);
export function matchCase(cases,name,plan) {
  const key=p=>JSON.stringify(p);
  return cases.find(c=>c.route===name && key(c.plan)===key(plan));
}
export function reasons(board,t,k,w,onSpacing=null) {
  const {facilities:f,areas,tiles,terrain_names:names}=board.data;
  const tile=tiles[t],a=areas[tile[1]],m=board.mask(t,k,w);
  let spacing='주변 시설과의 간격 제한';
  if(m&256){
    const [x,y]=tileXY(t),z=y-Math.ceil(x/2);let nearest=5;
    let source=null;
    for(let dx=-4;dx<=4;dx++)for(let dz=-4;dz<=4;dz++){
      const nx=x+dx,ny=z+dz+Math.ceil(nx/2),dist=Math.max(Math.abs(dx),Math.abs(dz),Math.abs(dx+dz));
      if(nx<0||nx>=W||ny<0||ny>=W||!dist||dist>=nearest)continue;
      const other=f[board.kind[ny*W+nx]];
      if((other.category===1||(other.category===2&&f[k].category===2))&&dist<=other.radius){
        spacing=other.name+' ('+nx+', '+ny+')에서 '+dist+'칸 · '+other.radius+'칸 이내 제한';nearest=dist;
        source={tile:ny*W+nx,radius:other.radius,spacing};
      }
    }
    if(source)onSpacing?.(source);
  }
  return ['지도 오브젝트의 건설 제한',names[tile[0]]+'에 '+f[k].name+' 건설 불가',
    f[board.kind[t]].name+' 점유','전체 시설 슬롯 소진','타일 소유 세력과의 관계 제한',
    a.name+'의 지역 한도 도달','함정은 지역 거점을 지배해야 설치 가능','담당 장수의 정책·개성 조건 미충족',spacing].filter((_,i)=>m&(1<<i));
}
