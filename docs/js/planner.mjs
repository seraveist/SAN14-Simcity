import {Atlas} from './map.mjs';
import {byId as el,tileXY,entries,replay,reasons} from './data.mjs';
import {openWorld,colors,maxRoutes,defaultBuilder,passable,cityAt,validateRoutes} from './world.mjs';

const state={board:null,selected:null,who:defaultBuilder,kind:9,overlay:false,origin:null,lines:[],active:-1};
const storageKey='san14-simcity:public-world:v2';
let atlas,catalog,worker,revision=0;
const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const notify=msg=>{el('status').textContent=msg;};
const show=(title,body)=>{el('dialogTitle').textContent=title;el('dialogBody').replaceChildren(...body);el('dialog').showModal();};
const data=()=>state.board.data;
const cityName=t=>data().areas[data().tiles[t][1]].name;
const label=t=>cityAt(data(),t)===t?cityName(t):cityName(t)+' ('+tileXY(t).join(', ')+')';
const selectedLine=()=>state.lines.find(l=>l.slot===state.active);
function closeTile(restoreFocus=false){
  const popup=el('tilePopup');
  if(popup.hidden)return;
  popup.hidden=true;
  if(restoreFocus)el('map').focus({preventScroll:true});
}
function positionTile(){
  const popup=el('tilePopup');
  if(popup.hidden||state.selected==null)return;
  const [x,y]=atlas.pixel(state.selected),map=el('map');
  if(x<0||x>map.clientWidth||y<0||y>map.clientHeight){closeTile();return;}
  const maxLeft=map.clientWidth-popup.offsetWidth-6,maxTop=map.clientHeight-popup.offsetHeight-6;
  popup.style.left=Math.max(6,Math.min(maxLeft,x+12<=maxLeft?x+12:x-popup.offsetWidth-12))+'px';
  popup.style.top=Math.max(6,Math.min(maxTop,y-popup.offsetHeight/2))+'px';
}
function openTile(){
  el('tilePopup').hidden=false;positionTile();
  const action=!el('removeFacility').hidden?el('removeFacility'):el('place');
  (action.disabled?el('closeTile'):action).focus({preventScroll:true});
}
function cursor(t){closeTile();if(t==null)return;state.selected=t;detail();atlas.render();}
function detail(){
  const {board:b,selected:t,kind:k,who:w}=state; const d=b.data;
  const placed=new Map(b.plan.map(p=>[p.tile,p]));
  el('count').textContent=placed.size;el('empty').hidden=!placed.size;el('undo').disabled=!b.history.length;
  el('items').replaceChildren(...Array.from(placed.values(),(p,i)=>{
    const li=node('li'),btn=node('button'),right=node('span',d.builders[p.who].name+' · '+tileXY(p.tile).join(', '));
    btn.append(node('b',(i+1)+'. '+d.facilities[p.kind].name),right);
    btn.onclick=()=>{state.origin=null;prompt();cursor(p.tile);atlas.go(p.tile);el('map').scrollIntoView({block:'nearest'});openTile();};li.append(btn);return li;
  }));
  el('reasons').replaceChildren();el('place').disabled=true;
  if(t==null){el('tileTitle').textContent='타일 선택';el('coords').textContent='';el('tileInfo').textContent='지도에서 타일을 선택하세요.';el('quotaBox').hidden=true;return;}
  const tile=d.tiles[t],a=d.areas[tile[1]],used=b.usage[tile[1]];
  el('tileTitle').textContent=a.valid?a.name:'지역 밖';el('coords').textContent=tileXY(t).join(', ');
  const existing=b.kind[t]?(placed.has(t)?'배치 시설 · ':'기존 시설 · ')+d.facilities[b.kind[t]].name:'빈 타일';
  const why=reasons(b,t,k,w);
  const editable=placed.has(t)||(b.kind[t]===9&&d.referenceWalls.includes(t));
  const del=el('removeFacility'),place=el('place');
  del.hidden=!editable;del.disabled=!editable;
  del.textContent=editable?d.facilities[b.kind[t]].name+' 삭제':'시설 삭제';
  place.hidden=editable&&why.length>0;
  place.textContent=d.facilities[k].name+' 배치';
  el('popupTile').textContent=a.name+' ('+tileXY(t).join(', ')+')';
  el('popupReason').hidden=editable||!why.length;el('popupReason').textContent=why.join(' · ');
  el('tileInfo').textContent=d.terrain_names[tile[0]]+' · '+existing+(why.length?' · 건설 불가':' · 건설 가능');
  el('quotaBox').hidden=!a.valid;el('quota').textContent=used+' / '+a.cap;
  el('quotaBar').style.width=(a.cap?Math.min(100,used/a.cap*100):100)+'%';
  const existingCount=b.existingUsage[tile[1]];
  el('remaining').textContent='기존 '+existingCount+' · 계획 +'+(used-existingCount)+' · 남은 수량 '+Math.max(0,a.cap-used);
  el('reasons').replaceChildren(...why.map(msg=>node('li',msg)));el('place').disabled=!!why.length;
}
function hover(tile){
  const t=state.board.data.tiles[tile];
  el('hover').textContent=tile!=null&&t?.[0]?state.board.data.areas[t[1]].name+' · '+state.board.data.terrain_names[t[0]]+'  ('+tileXY(tile).join(', ')+')':'타일을 선택하세요';
}
function makeLine(from,to) {
  const slot=colors.findIndex((_,i)=>!state.lines.some(l=>l.slot===i));
  return {from,to,slot,color:colors[slot],base:null,result:null,pending:true};
}
function planFile(){
  const removedWalls=[...state.board.removedWalls];
  return {version:removedWalls.length?3:2,map:'ce-world-1',routes:state.lines.map(l=>[l.from,l.to]),plan:entries(state.board),
    ...(removedWalls.length?{removedWalls}:{})};
}
function loadPlan(p){
  let routes;
  if(p?.version===1 && p.map==='ce-ko-1.0.2-gwangneung-v1' && p.mode==='demo' && Object.hasOwn(catalog.units,p.route)){
    routes=[catalog.units[p.route].slice(1)];
  } else if((p?.version===2||p?.version===3&&Array.isArray(p.removedWalls)) && p.map==='ce-world-1') routes=p.routes;
  else throw new Error('전국 지도용 배치 파일을 선택하세요.');
  const checked=validateRoutes(data(),routes),b=replay(data(),p.plan,p.version===3?p.removedWalls:[]);
  closeTile();
  state.board=b;state.lines=[];
  for(const [from,to] of checked)state.lines.push(makeLine(from,to));
  state.active=state.lines[0]?.slot??-1;state.origin=null;state.selected=null;
}
function remember(){try{localStorage.setItem(storageKey,JSON.stringify(planFile()));}catch{/* Private browsing. */}}
function prompt(){
  el('prompt').textContent=state.origin!=null?cityName(state.origin)+' 출발 · 목표 도시나 타일을 누르세요':
    state.lines.length===maxRoutes?'경로 5개 설정됨 · 타일을 눌러 시설을 배치하세요':'도시를 눌러 출발지를 선택하세요';
  el('cancel').hidden=state.origin==null;
  el('addRoute').disabled=state.lines.length>=maxRoutes;
}
function drawList(){
  const rows=state.lines.map(line=>{
    const row=node('li'),focus=node('button'),remove=node('button','×');
    const name=cityName(line.from)+' → '+label(line.to);
    const info=line.pending?'계산 중':line.result?line.result.days+'일 · '+(line.result.tiles.length-1)+'칸':
      line.error?'계산 실패':'도달 불가';
    row.style.setProperty('--route-color',line.color);
    focus.append(node('i',String(line.slot+1)),node('b',name),node('small',info));
    focus.setAttribute('aria-pressed',String(line.slot===state.active));
    focus.onclick=()=>{state.active=line.slot;drawList();atlas.fit(line.result?.tiles||[line.from,line.to]);};
    remove.setAttribute('aria-label',name+' 삭제');remove.onclick=()=>{
      state.lines=state.lines.filter(l=>l!==line);
      if(state.active===line.slot)state.active=state.lines[0]?.slot??-1;
      recalculate();
    };
    row.append(focus,remove);return row;
  });
  el('routes').replaceChildren(...rows);
  el('routeCount').textContent=state.lines.length+' / '+maxRoutes;
  const line=selectedLine(),r=line?.result,base=line?.base;
  el('days').textContent=r?r.days:'–';el('moves').textContent=r?r.tiles.length-1:'–';
  el('source').textContent=r?.quality==='reference'?'CE 대조 일치':'지도 추정';
  if(!line)el('resultNote').textContent='출발 도시와 목표를 선택하세요.';
  else if(line.pending)el('resultNote').textContent='현재 배치로 경로를 계산하고 있습니다.';
  else if(line.error)el('resultNote').textContent=line.error;
  else if(!r)el('resultNote').textContent='현재 배치로 목표에 진입할 수 없습니다.';
  else if(!state.board.plan.length&&!state.board.removedWalls.size)el('resultNote').textContent=cityName(line.from)+' → '+label(line.to)+' · 기본 배치';
  else if(base){
    const changed=base.tiles.length!==r.tiles.length||base.tiles.some((t,i)=>t!==r.tiles[i]);
    const delta=r.days-base.days;
    el('resultNote').textContent=(changed?'우회 경로':'기준 경로 유지')+' · 기본 '+base.days+'일 → '+r.days+'일'+(delta?' ('+(delta>0?'+':'')+delta+'일)':'');
  }else el('resultNote').textContent='현재 배치 기준';
  el('unit').textContent=line?'장사 · 몽충 · 1,000명 / '+(line.from===23037?'수춘 기준 기동력':'광릉 기준 기동력'):'';
  prompt();atlas.render();
}
function recalculate(){
  revision++;
  for(const l of state.lines){l.pending=true;l.result=null;l.base=null;l.error=null;}
  drawList();detail();remember();
  worker.postMessage({revision,routes:state.lines.map(l=>[l.from,l.to]),plan:entries(state.board),removedWalls:[...state.board.removedWalls]});
}
function addRoute(from,to){
  const routes=state.lines.map(l=>[l.from,l.to]);
  try{validateRoutes(data(),[...routes,[from,to]]);}
  catch(err){notify(err.message);return false;}
  const line=makeLine(from,to);state.lines.push(line);state.active=line.slot;state.origin=null;
  closeTile();
  recalculate();notify(cityName(from)+' → '+label(to)+' 경로를 추가했습니다.');return true;
}
function pick(tile){
  if(tile==null)return;
  cursor(tile);
  const city=cityAt(data(),tile);
  if(state.origin!=null){
    const target=city??tile;
    if(target===state.origin){notify('출발지와 다른 목표를 선택하세요.');return;}
    if(!passable(data(),target)){notify('진입할 수 있는 지형을 목표로 선택하세요.');return;}
    addRoute(state.origin,target);
  }else if(city!=null&&state.lines.length<maxRoutes){
    state.origin=city;el('originCity').value=city;prompt();atlas.render();
  }else if(city==null)openTile();
}
function examples(){
  const list=node('div');list.className='examples';
  for(const c of catalog.cases){
    const b=node('button');b.append(node('b',c.route),node('span',(c.plan.length?c.name:'기본 배치')+' · '+c.days+'일'));
    b.onclick=()=>{
      const from=c.tiles[0],to=c.tiles.at(-1);
      let line=state.lines.find(l=>l.from===from&&l.to===to);
      if(!line&&state.lines.length===maxRoutes){el('dialog').close();notify('예제 경로를 추가하려면 기존 경로 하나를 삭제하세요.');return;}
      const board=replay(data(),c.plan);
      if(!line){line=makeLine(from,to);state.lines.push(line);}
      closeTile();state.board=board;state.active=line.slot;state.origin=null;state.selected=c.plan.at(-1)?.[0]??null;
      el('dialog').close();recalculate();atlas.fit(c.tiles);notify('예제 배치로 변경했습니다.');
    };list.append(b);
  }
  show('CE 검산 배치',[node('p','선택한 예제가 현재 시설 배치를 교체합니다.'),list]);
}
function bind(){
  el('addRoute').onclick=()=>{
    const a=Number(el('originCity').value),b=Number(el('targetCity').value);
    if(addRoute(a,b))atlas.fit([a,b]);
  };
  const cancel=()=>{state.origin=null;prompt();atlas.render();};
  el('closeTile').onclick=()=>closeTile(true);
  el('cancel').onclick=cancel;window.addEventListener('keydown',e=>{if(e.key==='Escape'){closeTile(true);cancel();}});
  document.addEventListener('pointerdown',e=>{
    if(!e.target.closest('#tilePopup,.build-controls'))closeTile();
  });
  el('facility').onchange=e=>{state.kind=Number(e.target.value);detail();atlas.render();};
  el('builder').onchange=e=>{state.who=Number(e.target.value);detail();atlas.render();};
  for(const [id,val] of [['terrainLayer',false],['buildLayer',true]])el(id).onclick=()=>{
    state.overlay=val;el('terrainLayer').setAttribute('aria-pressed',String(!val));el('buildLayer').setAttribute('aria-pressed',String(val));
    el('layerKey').hidden=!val;atlas.render();
  };
  el('place').onclick=()=>{try{state.board.add(state.selected,state.kind,state.who);closeTile(true);recalculate();notify('가상 시설을 배치했습니다.');}catch(e){notify(e.message);}};
  el('removeFacility').onclick=()=>{
    if(!state.board.remove(state.selected))return;
    closeTile(true);recalculate();notify('선택한 타일의 시설을 삭제했습니다.');
  };
  el('undo').onclick=()=>{state.board.undo();recalculate();notify('마지막 시설 편집을 되돌렸습니다.');};
  el('zoomIn').onclick=()=>atlas.zoom(1.4);el('zoomOut').onclick=()=>atlas.zoom(1/1.4);
  el('fit').onclick=()=>atlas.fit([0,48399]);
  const jump=()=>{const a=data().areas.find(a=>a.valid&&a.name===el('region').value.trim());
    if(!a){notify('지역명을 확인하세요.');return;}cursor(a.center);atlas.go(a.center);};
  el('jump').onclick=jump;el('region').onkeydown=e=>{if(e.key==='Enter')jump();};
  el('examples').onclick=examples;el('close').onclick=()=>el('dialog').close();
  el('savePlan').onclick=()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify(planFile())],{type:'application/json'}));
    const a=node('a');a.href=url;a.download='삼국지14-전국배치.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
  };
  el('openPlan').onclick=()=>el('planFile').click();
  el('planFile').onchange=async e=>{
    const f=e.target.files[0];e.target.value='';if(!f)return;
    try{if(f.size>250000)throw new Error('파일이 너무 큽니다.');loadPlan(JSON.parse(await f.text()));recalculate();el('fit').click();notify('경로와 시설 배치를 불러왔습니다.');}
    catch(err){notify('불러오기 실패 · '+err.message);}
  };
  el('guide').onclick=()=>show('전국 지도 사용 안내',[
    node('p','도시를 누른 뒤 목표 도시나 타일을 누르세요. 경로는 다섯 개까지 추가할 수 있습니다. 목록의 경로를 누르면 해당 구간을 확대합니다.'),
    node('p','지도 아래에서 설치 주체와 시설을 고른 뒤 일반 타일을 누르세요. 타일 옆에서 배치하거나 삭제하면 모든 경로를 다시 계산합니다. 기본 토성도 삭제할 수 있고 되돌리기로 복원할 수 있습니다.'),
    node('p','공통 방어 측의 군사시설·장애물은 모든 경로를 막고, 도시 소속 시설은 그 도시에서 출발한 부대가 통과합니다. 함정은 통행할 수 있습니다.'),
    node('p','공개 지도는 지역 상한·시설 간격·지형 조건을 적용합니다. 세력 소유와 장수별 해금은 자유로 설정했고, 광릉 부근에는 검산용 기존 토성 다섯 개가 있습니다.'),
    node('p','장사·몽충 1,000명을 기준으로 수춘에서는 하후연, 다른 도시에서는 광릉 표본의 기동력을 씁니다. CE 대조 일치는 전체 경로와 일수를 직접 확인한 배치입니다. 지도 추정은 같은 방식으로 계산한 다른 조건입니다.'),
    node('p','드래그로 이동하고 휠이나 ＋·−로 확대하세요. 지도에 키보드 초점을 두면 방향키로 타일을 고르고 Enter로 지정합니다. 경로와 배치는 이 브라우저에 자동 저장됩니다.')]);
}
async function start(){
  const read=async name=>{const r=await fetch('./data/'+name+'.json');if(!r.ok)throw new Error('지도 자료를 읽을 수 없습니다.');return r.json();};
  const [world,refs,movement]=await Promise.all(['world','routes','movement'].map(read));catalog=refs;state.board=openWorld(world);
  const d=data(),cities=[...d.cities].sort((a,b)=>a.name.localeCompare(b.name,'ko'));
  for(const id of ['originCity','targetCity'])el(id).replaceChildren(...cities.map(c=>new Option(c.name,c.center)));
  el('originCity').value=23037;el('targetCity').value=22195;
  el('facility').replaceChildren(...d.facilities.slice(3,18).map((f,i)=>new Option(f.name,i+3)));el('facility').value=state.kind;
  el('builder').replaceChildren(new Option('공통 방어 측',defaultBuilder),...cities.map(c=>new Option(c.name+' 측',d.builders.findIndex(b=>b.city===c.name))));
  el('regions').replaceChildren(...d.areas.filter(a=>a.valid).map(a=>new Option(a.name,a.name)));
  try{const stored=localStorage.getItem(storageKey)??localStorage.getItem('san14-simcity:ce-ko-1.0.2-gwangneung-v1:demo');if(stored)loadPlan(JSON.parse(stored));}catch{/* Invalid or unavailable storage. */}
  atlas=new Atlas(el('map'),()=>state,pick,hover,cursor,positionTile);
  worker=new Worker(new URL('./world-worker.mjs',import.meta.url),{type:'module'});
  const fail=msg=>{for(const l of state.lines){l.pending=false;l.error=msg;}drawList();notify(msg);};
  worker.onerror=()=>fail('계산기를 시작할 수 없습니다. 페이지를 다시 열어 주세요.');
  worker.onmessage=({data:reply})=>{
    if(reply.revision!==revision)return;
    if(reply.error){fail(reply.error);return;}
    reply.results.forEach((r,i)=>Object.assign(state.lines[i],r,{pending:false}));
    drawList();
  };
  worker.postMessage({world,catalog,movement});bind();atlas.fit([0,48399]);recalculate();
  notify('51개 도시 · 343개 지역 · 220 × 220 타일');
}
start().catch(err=>notify('지도를 열 수 없습니다. '+err.message));
