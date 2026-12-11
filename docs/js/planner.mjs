import {Atlas,drawRestriction} from './map.mjs?v=7';
import {byId as el,tileXY,entries,replay} from './data.mjs?v=7';
import {openWorld,colors,maxRoutes,passable,cityAt,validateRoutes} from './world.mjs?v=7';
import {formations,ships,previewTraits,normalizeUnit,createProfile,traitTotal} from './mobility.mjs?v=11';

const state={board:null,selected:null,origin:null,lines:[],active:-1,newUnit:normalizeUnit()};
const storageKey='san14-simcity:public-world:v2';
let atlas,worker,revision=0;
const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const show=(title,body)=>{el('dialogTitle').textContent=title;el('dialogBody').replaceChildren(...body);el('dialog').showModal();};
const data=()=>state.board.data;
const cityName=t=>data().areas[data().tiles[t][1]].name;
const label=t=>cityAt(data(),t)===t?cityName(t):cityName(t)+' ('+tileXY(t).join(', ')+')';
function closeTile(restoreFocus=false){
  const popup=el('tilePopup');
  if(popup.hidden)return;
  popup.hidden=true;
  el('prompt').parentElement.hidden=false;
  if(restoreFocus)el('map').focus({preventScroll:true});
}
function positionTile(){
  const popup=el('tilePopup');
  if(popup.hidden||state.selected==null)return;
  const [x,y]=atlas.pixel(state.selected),map=el('map');
  if(x<0||x>map.clientWidth||y<0||y>map.clientHeight){closeTile();return;}
  const margin=6,gap=Math.max(12,Math.ceil(atlas.s/Math.sqrt(3))+2);
  const width=popup.offsetWidth,maxLeft=map.clientWidth-width-margin;
  let left,top;
  if(x+gap<=maxLeft || x-width-gap>=margin){
    popup.style.maxHeight='';
    left=x+gap<=maxLeft?x+gap:x-width-gap;
    top=y-popup.offsetHeight/2;
  }else{
    // A wide build menu on a phone must leave the selected hex tappable.
    const below=map.clientHeight-y>=y;
    popup.style.maxHeight=(Math.max(y,map.clientHeight-y)-gap-margin)+'px';
    left=x-width/2;
    top=below?y+gap:y-gap-popup.offsetHeight;
  }
  popup.style.left=Math.max(margin,Math.min(maxLeft,left))+'px';
  popup.style.top=Math.max(margin,Math.min(map.clientHeight-popup.offsetHeight-margin,top))+'px';
}
function openTile(){
  el('tilePopup').hidden=false;
  el('hover').hidden=true;
  el('prompt').parentElement.hidden=true;
  el('tileActions').hidden=false;
  el('buildMenu').hidden=true;
  positionTile();
  const first=el('tileActions').querySelector('button:not(:disabled):not([hidden])');
  (first??el('closeTile')).focus({preventScroll:true});
}
function cursor(t){
  closeTile();el('hover').hidden=true;
  if(t==null)return;
  state.selected=t;detail();atlas.render();
}
function clearSelection(restoreFocus=false){
  closeTile(restoreFocus);
  state.selected=null;
  el('hover').hidden=true;
  atlas.render();
}
function detail(){
  const {board:b,selected:t}=state; const d=b.data;
  const placed=new Map(b.plan.map(p=>[p.tile,p]));
  el('count').textContent=placed.size;el('empty').hidden=placed.size>0;el('undo').disabled=!b.history.length;
  el('items').replaceChildren(...Array.from(placed.values(),(p,i)=>{
    const li=node('li'),btn=node('button'),right=node('span',tileXY(p.tile).join(', '));
    btn.append(node('b',(i+1)+'. '+d.facilities[p.kind].name),right);
    btn.onclick=()=>{state.origin=null;prompt();cursor(p.tile);atlas.go(p.tile);el('map').scrollIntoView({block:'nearest'});openTile();};li.append(btn);return li;
  }));
  if(t==null)return;
  const tile=d.tiles[t], area=d.areas[tile[1]], facility=b.kind[t];
  el('popupTile').textContent=area.name+' ('+tileXY(t).join(', ')+')';
  const category=d.facilities[facility].category;
  el('startRoute').disabled=state.lines.length>=maxRoutes||!passable(d,t)||category===2||category===3;
  const {allowed,restriction}=b.constructionAt(t),canBuild=allowed.length>0;
  el('openBuild').disabled=!canBuild;
  el('openBuild').textContent=canBuild?'건설':'건설 불가';
  const editable=placed.has(t)||(facility===9&&d.referenceWalls.includes(t));
  el('removeFacility').hidden=!editable;
  el('removeFacility').textContent=editable?d.facilities[facility].name+' 삭제':'시설 삭제';
  const info=[d.terrain_names[tile[0]]];
  if(facility>2)info.push(d.facilities[facility].name);
  if(area.valid)info.push('지역 시설 '+b.usage[tile[1]]+'/'+area.cap);
  if(restriction==='cap')info.push('한도 도달');
  if(restriction==='partial')info.push('일부 시설 제한');
  if(restriction==='terrain')info.push('지형상 건설 불가');
  if(restriction==='other'&&!facility)info.push('조건상 건설 불가');
  el('quota').textContent=info.join(' · ');
}
function buildMenu(){
  const {board,selected}=state;
  if(selected==null)return;
  const {allowed}=board.constructionAt(selected);
  if(!allowed.length)return;
  el('allowedFacilities').replaceChildren(...allowed.map(kind=>{
    const button=node('button',board.data.facilities[kind].name);
    button.dataset.kind=kind;
    button.onclick=()=>{
      board.add(selected,kind);
      closeTile(true);recalculate();
    };
    return button;
  }));
  el('tileActions').hidden=true;
  el('buildMenu').hidden=false;
  positionTile();
  el('backTile').focus({preventScroll:true});
}
function hover(tile){
  const t=state.board.data.tiles[tile];
  el('hover').hidden=!t?.[0]||!el('tilePopup').hidden;
  if(!el('hover').hidden)el('hover').textContent=state.board.data.areas[t[1]].name+' · '+state.board.data.terrain_names[t[0]]+'  ('+tileXY(tile).join(', ')+')';
}
function makeLine(from,to,unit=state.newUnit) {
  const slot=colors.findIndex((_,i)=>!state.lines.some(l=>l.slot===i));
  return {from,to,unit:normalizeUnit(unit),slot,color:colors[slot],result:null,pending:true};
}
function planFile(){
  const removedWalls=[...state.board.removedWalls];
  return {version:5,map:'ce-world-1',routes:state.lines.map(l=>[l.from,l.to]),units:state.lines.map(l=>l.unit),newUnit:state.newUnit,plan:entries(state.board),removedWalls};
}
function loadPlan(p){
  let routes;
  if(p?.version===1 && p.map==='ce-ko-1.0.2-gwangneung-v1' && p.mode==='demo' && typeof p.route==='string'){
    routes=[p.route.split(' → ').map(name=>data().cities.find(city=>city.name===name)?.center)];
  } else if((p?.version===2||[3,4,5].includes(p?.version)&&Array.isArray(p.removedWalls)) && p.map==='ce-world-1') routes=p.routes;
  else throw new Error('전국 지도용 배치 파일을 선택하세요.');
  const checked=validateRoutes(data(),routes),b=replay(data(),p.plan,p.version>=3?p.removedWalls:[]);
  if(p.version===5&&(!Array.isArray(p.units)||p.units.length!==checked.length))throw new Error('경로별 부대 조건을 확인하세요.');
  const units=checked.map((_,i)=>normalizeUnit(p.version===5?p.units[i]:undefined));
  const nextUnit=normalizeUnit(p.version===5?p.newUnit:undefined);
  closeTile();
  state.board=b;state.lines=[];
  state.newUnit=nextUnit;
  for(const [i,[from,to]] of checked.entries())state.lines.push(makeLine(from,to,units[i]));
  state.active=state.lines[0]?.slot??-1;state.origin=null;state.selected=null;
}
function remember(){try{localStorage.setItem(storageKey,JSON.stringify(planFile()));}catch{/* Private browsing. */}}
function unitControls(){
  const line=state.lines.find(l=>l.slot===state.active),unit=line?.unit??state.newUnit;
  if(line)state.newUnit=normalizeUnit(unit);
  el('unitFormation').value=unit.formation;el('unitShip').value=unit.ship;
  el('unitPolicy').value=unit.policyLevel;el('unitNavalPolicy').value=unit.navalPolicyLevel;
  el('unitAge').value=unit.age;el('unitConfused').checked=unit.confused;el('unitCrane').checked=unit.crane;
  for(const input of el('unitTraits').querySelectorAll('input'))input.checked=unit.traits.includes(Number(input.value));
  el('unitAgeLabel').hidden=!unit.traits.some(id=>id===144||id===177);
  el('unitConfusedLabel').hidden=!unit.traits.includes(188);
  el('unitCraneLabel').hidden=unit.formation!==5;
  const form=formations.find(f=>f[0]===unit.formation)[1],ship=ships.find(f=>f[0]===unit.ship)[1];
  el('unitSummary').textContent='부대 조건 · '+form+' / '+ship+' · 강화 Lv'+unit.policyLevel;
  el('unitTarget').textContent=line?'선택 경로 '+(line.slot+1)+'에 적용합니다. 새 경로도 같은 조건으로 추가됩니다.':'새 경로에 적용할 조건입니다.';
  const profile=createProfile(unit),percent=traitTotal(unit)*5;
  el('unitMobility').textContent='실효 기동 · 육상 '+profile.baseSpeed.toFixed(3)+' / 수상 '+profile.terrain[14].speed.toFixed(3)+(percent?' · 개성 +'+percent+'%':'');
}
function editUnit(){
  if(!el('unitAge').checkValidity()){el('unitAge').reportValidity();return;}
  const unit=normalizeUnit({formation:Number(el('unitFormation').value),ship:Number(el('unitShip').value),
    policyLevel:Number(el('unitPolicy').value),navalPolicyLevel:Number(el('unitNavalPolicy').value),
    traits:[...el('unitTraits').querySelectorAll('input:checked')].map(i=>Number(i.value)),age:Number(el('unitAge').value),
    confused:el('unitConfused').checked,crane:el('unitCrane').checked});
  const line=state.lines.find(l=>l.slot===state.active);
  if(line)line.unit=unit;
  state.newUnit=normalizeUnit(unit);recalculate();
}
function prompt(){
  el('prompt').textContent=state.origin!=null?label(state.origin)+' 출발 · 목표 도시나 타일을 누르세요':
    state.lines.length===maxRoutes?'경로 5개 설정됨 · 타일을 눌러 시설을 배치하세요':'지도에서 타일을 선택하세요';
  el('cancel').hidden=state.origin==null;
  el('addRoute').disabled=state.lines.length>=maxRoutes;
}
function drawList(){
  const rows=state.lines.map(line=>{
    const row=node('li'),focus=node('button'),remove=node('button','×');
    const name=label(line.from)+' → '+label(line.to);
    const info=line.pending?'계산 중':line.result?(line.result.tiles.length-1)+'칸':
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
  unitControls();prompt();atlas.render();
}
function recalculate(){
  revision++;
  for(const l of state.lines){l.pending=true;l.result=null;l.error=null;}
  drawList();detail();remember();
  worker.postMessage({revision,routes:state.lines.map(l=>[l.from,l.to]),units:state.lines.map(l=>l.unit),plan:entries(state.board),removedWalls:[...state.board.removedWalls]});
}
function addRoute(from,to){
  const routes=state.lines.map(l=>[l.from,l.to]);
  try{validateRoutes(data(),[...routes,[from,to]]);}
  catch(err){el('prompt').textContent=err.message;return false;}
  const line=makeLine(from,to);state.lines.push(line);state.active=line.slot;state.origin=null;
  closeTile();
  recalculate();return true;
}
function pick(tile){
  if(tile==null){clearSelection();return;}
  if(state.origin==null && state.selected===tile && !el('tilePopup').hidden){
    clearSelection(true);
    return;
  }
  cursor(tile);
  if(atlas.overview && state.origin==null)atlas.go(tile);
  if(state.origin==null){openTile();return;}
  if(tile===state.origin){el('prompt').textContent='출발지와 다른 목표를 선택하세요.';return;}
  if(!passable(data(),tile)){el('prompt').textContent='진입할 수 있는 목표 타일을 선택하세요.';return;}
  addRoute(state.origin,tile);
}
function bind(){
  el('addRoute').onclick=()=>{
    const a=Number(el('originCity').value),b=Number(el('targetCity').value);
    if(addRoute(a,b))atlas.fit([a,b]);
  };
  const cancel=()=>{state.origin=null;prompt();atlas.render();};
  el('closeTile').onclick=()=>clearSelection(true);
  el('startRoute').onclick=()=>{
    state.origin=state.selected;
    const city=cityAt(data(),state.origin);
    if(city!=null)el('originCity').value=city;
    closeTile(true);prompt();atlas.render();
  };
  el('openBuild').onclick=buildMenu;
  el('backTile').onclick=openTile;
  el('cancel').onclick=cancel;window.addEventListener('keydown',e=>{if(e.key==='Escape'){clearSelection(true);cancel();}});
  document.addEventListener('pointerdown',e=>{
    if(!e.target.closest('#tilePopup,#map')&&!el('tilePopup').hidden)clearSelection();
  });
  el('removeFacility').onclick=()=>{
    if(!state.board.remove(state.selected))return;
    closeTile(true);recalculate();
  };
  el('undo').onclick=()=>{closeTile();state.board.undo();recalculate();};
  el('zoomIn').onclick=()=>atlas.zoom(1.4);el('zoomOut').onclick=()=>atlas.zoom(1/1.4);
  el('fit').onclick=()=>atlas.fit([0,48399]);
  const jump=()=>{const a=data().areas.find(a=>a.valid&&a.name===el('region').value.trim());
    if(!a){el('region').setCustomValidity('지역명을 확인하세요.');el('region').reportValidity();return;}cursor(a.center);atlas.go(a.center);};
  el('region').oninput=()=>el('region').setCustomValidity('');
  el('jump').onclick=jump;el('region').onkeydown=e=>{if(e.key==='Enter')jump();};
  el('close').onclick=()=>el('dialog').close();
  el('savePlan').onclick=()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify(planFile())],{type:'application/json'}));
    const a=node('a');a.href=url;a.download='삼국지14-전국배치.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
  };
  el('openPlan').onclick=()=>el('planFile').click();
  el('planFile').onchange=async e=>{
    const f=e.target.files[0];e.target.value='';if(!f)return;
    try{if(f.size>250000)throw new Error('파일이 너무 큽니다.');loadPlan(JSON.parse(await f.text()));recalculate();el('fit').click();}
    catch(err){show('배치 불러오기 실패',[node('p',err.message)]);}
  };
  el('guide').onclick=()=>show('전국 지도 사용 안내',[
    node('p','타일을 누르고 경로 시작을 선택한 뒤 목표 타일을 누르세요. 경로는 다섯 개까지 추가할 수 있고, 목록에서 경로를 누르면 해당 구간을 확대합니다.'),
    node('p','타일에서 건설을 누른 뒤 시설 이름을 선택하면 바로 건설합니다. 가능한 시설이 하나도 없으면 건설 불가로 표시됩니다.'),
    node('p','확대 지도에서 옅은 빗금은 지형상 건설할 수 없는 칸입니다. 저산·중산에는 망대·낙석을, 대하에는 화선·철쇄를 놓을 수 있습니다.'),
    node('p','타일 오른쪽 위의 점(·)은 일부 시설 제한, 가로선(−)은 지역 한도 도달, ×는 주변 시설 등으로 모두 막힌 빈칸을 뜻합니다. 타일을 선택하면 소속 지역의 경계와 시설 수를 확인할 수 있습니다.'),
    node('p','설치한 시설과 기본 토성은 타일을 눌러 삭제할 수 있습니다. 배치 목록의 되돌리기로 직전 편집을 취소할 수 있습니다.'),
    node('p','드래그로 이동하고 두 손가락이나 휠, ＋·−로 확대하세요. 지도에 키보드 초점을 두면 방향키로 타일을 고르고 Enter로 지정합니다. 경로와 배치는 이 브라우저에 자동 저장됩니다.')]);
}
async function start(){
  const response=await fetch('./data/world.json');
  if(!response.ok)throw new Error('지도 자료를 읽을 수 없습니다.');
  const world=await response.json();
  state.board=openWorld(world);
  const d=data(),cities=[...d.cities].sort((a,b)=>a.name.localeCompare(b.name,'ko'));
  for(const id of ['originCity','targetCity'])el(id).replaceChildren(...cities.map(c=>new Option(c.name,c.center)));
  el('originCity').value=23037;el('targetCity').value=22195;
  for(const [id,options] of [['unitFormation',formations],['unitShip',ships]])el(id).replaceChildren(...options.map(([value,name])=>new Option(name,value)));
  for(const id of ['unitPolicy','unitNavalPolicy'])el(id).replaceChildren(...Array.from({length:11},(_,i)=>new Option(i?'Lv'+i:'없음',i)));
  for(const [id,name] of previewTraits){
    const label=node('label'),input=node('input');input.type='checkbox';input.value=id;
    label.className='check';label.append(input,document.createTextNode(name));el('unitTraits').append(label);
  }
  for(const input of el('unitSettings').querySelectorAll('input,select'))input.onchange=editUnit;
  for(const icon of el('layerKey').querySelectorAll('canvas')){
    drawRestriction(icon.getContext('2d'),icon.width/2,icon.height/2,icon.dataset.reason,8);
  }
  el('regions').replaceChildren(...d.areas.filter(a=>a.valid).map(a=>new Option(a.name,a.name)));
  try{const stored=localStorage.getItem(storageKey)??localStorage.getItem('san14-simcity:ce-ko-1.0.2-gwangneung-v1:demo');if(stored)loadPlan(JSON.parse(stored));}catch{/* Invalid or unavailable storage. */}
  atlas=new Atlas(el('map'),()=>state,pick,hover,cursor,positionTile,clearSelection);
  worker=new Worker(new URL('./world-worker.mjs?v=11',import.meta.url),{type:'module'});
  const fail=msg=>{for(const l of state.lines){l.pending=false;l.error=msg;}drawList();el('prompt').textContent=msg;};
  worker.onerror=()=>fail('계산기를 시작할 수 없습니다. 페이지를 다시 열어 주세요.');
  worker.onmessage=({data:reply})=>{
    if(reply.revision!==revision)return;
    if(reply.error){fail(reply.error);return;}
    reply.results.forEach((result,i)=>Object.assign(state.lines[i],{result,pending:false}));
    drawList();
  };
  worker.postMessage({world});bind();atlas.fit([0,48399]);recalculate();
}
start().catch(err=>{el('prompt').textContent='지도를 열 수 없습니다. '+err.message;});
