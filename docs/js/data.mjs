import {Board} from './board.mjs';

export const W=220, size=W*W;
export const snapshotHash='6e67026fc9d823a2a5e85cc523fd930a109783a7d1a6f84ff8214e6727ff80c1';
export const boardHash='da9a61d00b8129031c00ca00906a467111b178faf6fd10bbd868c9acee3198c8';
export const byId=id=>document.getElementById(id);
export const tileXY=t=>[t%W,Math.floor(t/W)];
export async function hash(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
}
export async function unzip(blob,limit) {
  if(blob.size>limit)throw new Error('파일 크기가 지원 범위를 벗어납니다.');
  const reader=blob.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  let length=0;const parts=[];
  for(;;){
    const {done,value}=await reader.read();if(done)break;
    length+=value.length;
    if(length>limit){await reader.cancel();throw new Error('파일의 압축 해제 크기가 다릅니다.');}
    parts.push(value);
  }
  const out=new Uint8Array(length);let cursor=0;
  for(const part of parts){out.set(part,cursor);cursor+=part.length;}
  return out;
}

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

export function replay(data,entries) {
  if(!Array.isArray(entries)||entries.length>3000)throw new Error('배치 개수가 올바르지 않습니다.');
  const b=new Board(data);
  entries.forEach((p,i)=>{
    if(!Array.isArray(p)||p.length!==3||!p.every(Number.isInteger)||p[0]<0||p[0]>=size||
       p[1]<3||p[1]>17||p[2]<0||p[2]>=data.builders.length||b.mask(...p))throw new Error((i+1)+'번째 시설을 배치할 수 없습니다.');
    b.add(...p);
  });
  return b;
}
export const entries=b=>b.plan.map(({tile,kind,who})=>[tile,kind,who]);
export function matchCase(cases,name,plan) {
  const key=p=>JSON.stringify(p);
  return cases.find(c=>c.route===name && key(c.plan)===key(plan));
}
export function reasons(board,t,k,w) {
  const {facilities:f,areas,tiles,terrain_names:names}=board.data;
  const tile=tiles[t],a=areas[tile[1]],m=board.mask(t,k,w);
  let spacing='주변 시설과의 간격 제한';
  if(m&256){
    const [x,y]=tileXY(t),z=y-Math.ceil(x/2);let nearest=5;
    for(let dx=-4;dx<=4;dx++)for(let dz=-4;dz<=4;dz++){
      const nx=x+dx,ny=z+dz+Math.ceil(nx/2),dist=Math.max(Math.abs(dx),Math.abs(dz),Math.abs(dx+dz));
      if(nx<0||nx>=W||ny<0||ny>=W||!dist||dist>=nearest)continue;
      const other=f[board.kind[ny*W+nx]];
      if((other.category===1||(other.category===2&&f[k].category===2))&&dist<=other.radius){
        spacing=other.name+' ('+nx+', '+ny+')에서 '+dist+'칸 · '+other.radius+'칸 이내 제한';nearest=dist;
      }
    }
  }
  return ['지도 오브젝트의 건설 제한',names[tile[0]]+'에 '+f[k].name+' 건설 불가',
    f[board.kind[t]].name+' 점유','전체 시설 슬롯 소진','타일 소유 세력과의 관계 제한',
    a.name+'의 지역 한도 도달','함정은 지역 거점을 지배해야 설치 가능','담당 장수의 정책·개성 조건 미충족',spacing].filter((_,i)=>m&(1<<i));
}
