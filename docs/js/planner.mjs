import {choices,activate,removeLine,recoverLine} from './actions.mjs?v=13';
import {Atlas,drawRestriction,land as terrainColors} from './map.mjs?v=14';
import {byId as el,tileXY,reasons} from './data.mjs?v=14';
import {openWorld,colors,maxRoutes,passable,cityAt,validateRoutes} from './world.mjs?v=14';
import {storageKey,legacyKey,savePlan,readPlan,regionOptions,layout,blankLayout,emptyBoard} from './plans.mjs?v=14';
import {changeText} from './compare.mjs?v=12';
import {comparisonLayout,routeSummary} from './comparison-view.mjs?v=15';
import {formations,ships,previewTraits,normalizeUnit,createProfile,traitTotal} from './mobility.mjs?v=11';

const state={board:null,selected:null,origin:null,lines:[],deleted:null,active:-1,newUnit:normalizeUnit(),baseline:null,showBaseline:true};
let atlas,worker,revision=0,fitRequest=null;
let paused=false,recovery=null;
const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const show=(title,body)=>{el('dialogTitle').textContent=title;el('dialogBody').replaceChildren(...body);el('dialog').showModal();};
const data=()=>state.board.data;
const cityName=t=>data().areas[data().tiles[t][1]].name;
const label=t=>cityAt(data(),t)===t?cityName(t):cityName(t)+' ('+tileXY(t).join(', ')+')';
function closeTile(restoreFocus=false){
  const popup=el('tilePopup');
  state.influence=null;
  if(popup.hidden)return;
  dockSide=null;popup.hidden=true;
  el('prompt').parentElement.hidden=false;
  if(restoreFocus)el('map').focus({preventScroll:true});
}
let dockSide;
function positionTile(){
  const popup=el('tilePopup');
  if(popup.hidden||state.selected==null||smallScreen.matches)return;
  const [x,y]=atlas.pixel(state.selected),map=el('map'),w=map.clientWidth,h=map.clientHeight;
  if(x<0||x>w||y<0||y>h){closeTile();return;}
  const edge=6,gap=Math.ceil(atlas.s*1.48)+2,width=popup.offsetWidth;
  const roomX=Math.max(w-x,x)-edge,roomY=Math.max(h-y,y)-edge;
  const cap=roomX<width+gap?Math.floor(roomY-gap)+'px':'';
  if(popup.style.maxHeight!==cap)popup.style.maxHeight=cap;
  const height=popup.offsetHeight,spots=[];
  const left=Math.max(edge,Math.min(w-width-edge,x-width/2));
  const top=Math.max(edge,Math.min(h-height-edge,y-height/2));
  const right=x+gap+width<=w-edge,west=x-gap-width>=edge;
  if(right)spots.push([x+gap,top,'R']);
  if(west)spots.push([x-gap-width,top,'L']);
  const down=Math.max(edge,Math.min(h-height-edge,y-8));
  const up=Math.max(edge,Math.min(h-height-edge,y-height+8));
  if(right)spots.push([x+gap,down,'RD'],[x+gap,up,'RU']);
  if(west)spots.push([x-gap-width,up,'LU'],[x-gap-width,down,'LD']);
  if(y+gap+height<=h-edge)spots.push([left,y+gap,'D']);
  if(y-gap-height>=edge)spots.push([left,y-gap-height,'U']);
  if(!spots.length)spots.push([left,y<h/2?y+gap:y-gap-height,'edge']);
  // Prefer a free side of the selected hex. Count projected tiles, never change search inputs.
  const same=dockSide?.tile===state.selected&&dockSide?.w===w&&dockSide?.h===h&&dockSide?.s===atlas.s;
  const held=same&&spots.find(p=>p[2]===dockSide.side);
  let best=held||spots[0],least=Infinity;
  if(!held&&spots.length>1&&state.lines.length){
    const points=[];
    for(const line of state.lines){
      const paths=[line.result?.tiles];
      if(state.showBaseline&&line.slot===state.active&&line.change?.status==='changed')paths.push(line.baseline?.tiles);
      for(const path of paths)if(path)for(const tile of path){
        const [u,v]=atlas.pixel(tile);
        points.push([u,v,line.slot===state.active?3:1]);
      }
    }
    for(const candidate of spots){
      const [u,v]=candidate;
      let score=0;
      for(const [px,py,weight] of points){
        if(px>u-11&&px<u+width+11&&py>v-11&&py<v+height+11)score+=weight;
      }
      if(score<least){least=score;best=candidate;}
      if(!least)break;
    }
  }
  if(!held)dockSide={tile:state.selected,w,h,s:atlas.s,side:best[2]};
  popup.style.transform='translate('+Math.round(best[0])+'px,'+Math.round(best[1])+'px)';
}

function openTile(back=false){
  el('tilePopup').hidden=false;
  el('hover').hidden=true;
  el('prompt').parentElement.hidden=true;
  el('tileActions').hidden=false;
  el('openBuild').setAttribute('aria-expanded','false');
  el('buildMenu').hidden=true;
  el('tilePopup').scrollTop=0;
  positionTile();
  showDock();
  const focus=back?el('openBuild'):el('startRoute');
  (focus.hidden?el('closeTile'):focus).focus({preventScroll:true});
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
function placements(){
  const b=state.board,walls=b.data.referenceWalls;
  // Legacy saves may still contain original walls. List them like other editable facilities.
  const placed=new Map();
  for(const tile of walls)if(!b.removedWalls.has(tile))placed.set(tile,{tile,kind:b.kind[tile]});
  for(const p of b.plan)placed.set(p.tile,p);
  el('count').textContent=placed.size;
  el('empty').hidden=placed.size>0;
  el('resetPlan').disabled=!placed.size;
  el('mobileUndo').disabled=el('undo').disabled=!b.history.length;
  el('mobileCount').textContent='배치 시설 '+placed.size+'개';
  const items=el('items');
  const rows=Array.from(placed.values(),(p,i)=>{
    const existing=items.children[i];
    if(existing?.placement?.tile===p.tile&&existing.placement.kind===p.kind)return existing;
    const li=node('li'),btn=node('button'),right=node('span',tileXY(p.tile).join(', '));
    li.placement=p;
    btn.append(node('b',(i+1)+'. '+b.data.facilities[p.kind].name),right);
    btn.onclick=()=>{clearRouteFeedback();state.origin=null;prompt();cursor(p.tile);atlas.go(p.tile);el('map').scrollIntoView({block:'nearest'});openTile();};li.append(btn);return li;
  });
  // Selecting a new unit or pinning a baseline should not rebuild thousands of controls.
  for(let i=0;i<rows.length;i++){
    if(!items.children[i])items.append(rows[i]);
    else if(items.children[i]!==rows[i])items.children[i].replaceWith(rows[i]);
  }
  while(items.children.length>rows.length)items.lastChild.remove();
}
const smallScreen=matchMedia('(max-width:720px)');
const directBuild=new Map([[16,'chainBuild'],[13,'fireBuild'],[15,'towerBuild'],[17,'rockBuild']]);
let recentKind=9;
function updateMapUI(){
  if(el('layerKey').hidden!==atlas.overview){
    el('layerKey').hidden=atlas.overview;
    el('overviewKey').hidden=!atlas.overview;
  }
  positionTile();
}
function terrainPalette(){
  const palette=node('div');
  palette.className='terrainPalette';
  for(const [id,kinds] of state.board.kindsByTerrain.entries()){
    if(!kinds?.length)continue;
    const label=node('span'),chip=node('i');
    chip.style.backgroundColor=terrainColors[id];
    chip.setAttribute('aria-hidden','true');
    label.append(chip,data().terrain_names[id]);
    palette.append(label);
  }
  return palette;
}
function moveDock(){
  const p=el('tilePopup'),current=p.contains(document.activeElement)?document.activeElement:null;
  p.removeAttribute('style');
  if(smallScreen.matches)el('mapWrap').after(p);
  else el('map').after(p);
  if(!p.hidden)positionTile();
  current?.focus({preventScroll:true});
}
function showDock(){
  const p=el('tilePopup');
  if(!smallScreen.matches||p.hidden)return;
  const r=p.getBoundingClientRect();
  if(r.bottom>innerHeight||r.top<0)p.scrollIntoView({block:'nearest'});
}
function detail(){
  const {board:b,selected:t}=state;
  if(t==null)return;
  const d=b.data,tile=d.tiles[t],area=d.areas[tile[1]],facility=b.kind[t],current=d.facilities[facility];
  const {category}=current,full=state.lines.length>=maxRoutes;
  const {restriction}=b.constructionAt(t),allowed=choices(b,t),canBuild=allowed.length>0;
  const start=el('startRoute'),menu=el('openBuild'),quick=el('quickBuild'),remove=el('removeFacility');
  el('popupTile').textContent=area.name+' '+tileXY(t).join(',');
  el('quota').textContent=d.terrain_names[tile[0]]+(area.valid?' · 시설 '+b.usage[tile[1]]+'/'+area.cap:'');
  start.hidden=start.disabled=full||!passable(d,t)||category===2||category===3;
  for(const [kind,id] of directBuild){
    const button=el(id);
    button.hidden=button.disabled=facility===kind||!allowed.includes(kind);
    if(!button.hidden)button.textContent=d.facilities[kind].name+(facility?'로 교체':' 설치');
  }
  const hasMenu=allowed.some(k=>!directBuild.has(k));
  menu.hidden=menu.disabled=!hasMenu;
  const canQuick=hasMenu&&!facility&&allowed.includes(recentKind);
  menu.textContent=(facility?'교체':'시설')+' '+allowed.length+'종';
  const purpose=facility?current.name+' 교체':'시설 설치';
  menu.setAttribute('aria-label',purpose+' 목록 열기 · '+allowed.length+'종');
  el('currentKind').hidden=!facility;
  el('currentKind').textContent=facility?current.name+' 대신 설치할 시설을 선택하세요.':'';
  el('allowedFacilities').setAttribute('aria-label',purpose+' 후보');
  quick.hidden=quick.disabled=!canQuick;
  if(!quick.hidden){
    quick.textContent=d.facilities[recentKind].name+' 설치';
    quick.dataset.kind=recentKind;
  }
  remove.hidden=facility<=2;
  if(!remove.hidden)remove.textContent=current.name+' 삭제';
  const groups=new Map(),hint=el('tileHint'),why=el('restrictions');
  let influence=current.radius&&[1,2].includes(category)?{tile:t,radius:current.radius}:null;
  let count=0;
  if((!facility||category===4)&&restriction&&restriction!=='terrain'){
    // Within the terrain candidates, the same mask and spacing type have identical explanations.
    const found=new Map();
    for(const k of b.kindsByTerrain[tile[0]]??[]){
      const mask=b.mask(t,k);
      if(!mask)continue;
      const key=mask*2+Number(d.facilities[k].category===2);
      if(!found.has(key))found.set(key,reasons(b,t,k,0,source=>{influence??=source;}).join(' · '));
      const reason=found.get(key);
      if(!groups.has(reason))groups.set(reason,[]);
      groups.get(reason).push(d.facilities[k].name);
      count++;
    }
  }
  state.influence=influence;
  why.open=false;why.hidden=!groups.size;
  const notes=[];
  if(influence?.tile===t)notes.push('주변 '+influence.radius+'칸 이내 '+(category===2?'군사시설':'시설')+' 건설 제한');
  else if(restriction==='terrain'&&!facility)notes.push('지형상 건설 불가');
  if(full && !facility)notes.push('경로 5개 사용 중');
  else if(!full&&start.hidden&&!facility)notes.push('출발 불가');
  if(!canBuild&&facility<=2&&!notes.length&&!groups.size)notes.push('건설 불가');
  hint.textContent=notes.join(' · ');hint.hidden=!notes.length;
  if(groups.size){
    const reason=restriction==='cap'?'지역 한도 도달':influence&&influence.tile!==t?
      d.facilities[b.kind[influence.tile]].name+' '+influence.radius+'칸 이내':
      groups.size===1?[...groups.keys()][0]:'건설 조건';
    el('reasonTitle').textContent=reason+' · '+(canBuild?count+'종 제한':'건설 불가');
    el('restrictionList').replaceChildren(...Array.from(groups,([why,names])=>{
      const item=node('p');item.append(node('b',names.join(' · ')),node('span',why));return item;
    }));
  }
  el('selectionStatus').textContent=[el('popupTile').textContent,el('quota').textContent,
    facility>2?current.name:'',hint.textContent,groups.size?el('reasonTitle').textContent:''].join(' ');
}
function install(kind){
  const {board,selected}=state;
  if(selected==null||el('tilePopup').hidden||!choices(board,selected).includes(kind))return;
  board.add(selected,kind);
  if(!directBuild.has(kind))recentKind=kind;
  closeTile(true);recalculate();
}
function buildMenu(){
  const {board,selected}=state;
  if(selected==null)return;
  const allowed=choices(board,selected);
  if(!allowed.length)return;
  el('restrictions').open=false;
  el('allowedFacilities').replaceChildren(...allowed.map(kind=>{
    const name=board.data.facilities[kind].name,button=node('button',name);
    button.setAttribute('aria-label',name+(board.kind[selected]?' 교체':' 설치'));
    button.dataset.kind=kind;
    button.onclick=()=>install(kind);
    return button;
  }));
  el('tileActions').hidden=true;
  el('buildMenu').hidden=false;
  el('openBuild').setAttribute('aria-expanded','true');
  positionTile();showDock();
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
function loadPlan(p){
  const restored=readPlan(data(),p);
  closeTile();
  el('compareOptions').open=false;
  el('unitWarning').hidden=true;
  Object.assign(state,restored,{origin:null,selected:null,deleted:null});
  for(const line of state.lines)line.color=colors[line.slot];
}
function download(text,name){
  const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
  const a=node('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
}
function pauseSaving(raw=null){
  paused=true;recovery=raw;
  el('storageWarning').hidden=false;
  el('storageMessage').textContent=raw===null?
    '자동 저장이 중지됐습니다. 배치 목록의 저장 버튼으로 파일을 보관하세요.':
    '자동 저장본을 열 수 없어 원본을 보존했습니다. 원본을 내려받거나 정상 파일을 불러온 뒤 저장을 재개하세요.';
  el('recover').hidden=raw===null;
  el('resumeSave').textContent=raw===null?'자동 저장 다시 시도':'현재 배치로 저장 재개';
}
function remember(){
  if(paused)return;
  try{localStorage.setItem(storageKey,JSON.stringify(savePlan(state)));}
  catch{pauseSaving();}
}
function resumeSaving(){
  try{
    if(recovery!==null)localStorage.setItem(storageKey+':backup:'+Date.now(),recovery);
    localStorage.setItem(storageKey,JSON.stringify(savePlan(state)));
    paused=false;recovery=null;el('storageWarning').hidden=true;
  }catch{show('저장 공간을 확인하세요',[node('p','자동 저장을 재개할 수 없습니다. 배치 목록의 저장 버튼으로 파일을 내려받으세요.')]);}
}
function unitControls(){
  const line=state.lines.find(l=>l.slot===state.active),unit=line?.unit??state.newUnit;
  el('unitFormation').value=unit.formation;el('unitShip').value=unit.ship;
  el('unitPolicy').value=unit.policyLevel;el('unitNavalPolicy').value=unit.navalPolicyLevel;
  el('unitAge').value=unit.age;el('unitConfused').checked=unit.confused;el('unitCrane').checked=unit.crane;
  for(const input of el('unitTraits').querySelectorAll('input'))input.checked=unit.traits.includes(Number(input.value));
  el('unitAgeLabel').hidden=!unit.traits.some(id=>id===144||id===177);
  el('unitConfusedLabel').hidden=!unit.traits.includes(188);
  el('unitCraneLabel').hidden=unit.formation!==5;
  const form=formations.find(f=>f[0]===unit.formation)[1],ship=ships.find(f=>f[0]===unit.ship)[1];
  el('unitPolicy').disabled=unit.formation===14;
  el('unitSummary').textContent=(line?(line.slot+1)+'번 ':'새 경로 ')+'부대 조건 · '+form+' / '+ship+' · '+(unit.formation===14?'진형 강화 미적용':'강화 Lv'+unit.policyLevel);
  el('unitTarget').textContent=line?(line.slot+1)+'번 '+label(line.from)+' → '+label(line.to)+'에 적용합니다. 새 경로도 이 조건을 사용합니다.':'새 경로에 적용할 조건입니다.';
  const profile=createProfile(unit),percent=traitTotal(unit)*5;
  el('unitMobility').textContent='실효 기동 · 육상 '+profile.baseSpeed.toFixed(3)+' / 수상 '+profile.terrain[14].speed.toFixed(3)+(percent?' · 개성 +'+percent+'%':'');
}
function editUnit(){
  const age=el('unitAge');
  const line=state.lines.find(l=>l.slot===state.active);
  el('unitWarning').hidden=age.checkValidity();
  if(!el('unitWarning').hidden){
    age.value=(line?.unit??state.newUnit).age;
    el('unitWarning').textContent='연령은 0~150의 정수입니다. 이전 연령 '+age.value+'세를 적용했습니다.';
  }
  const unit=normalizeUnit({formation:Number(el('unitFormation').value),ship:Number(el('unitShip').value),
    policyLevel:Number(el('unitPolicy').value),navalPolicyLevel:Number(el('unitNavalPolicy').value),
    traits:[...el('unitTraits').querySelectorAll('input:checked')].map(i=>Number(i.value)),age:Number(el('unitAge').value),
    confused:el('unitConfused').checked,crane:el('unitCrane').checked});
  if(line)line.unit=unit;
  state.newUnit=normalizeUnit(unit);recalculate();
}
function prompt(){
  el('mapExisting').hidden=true;
  el('prompt').textContent=state.origin!=null?label(state.origin)+' 출발 · 목표 도시나 타일을 누르세요':
    (state.lines.length||state.board.plan.length?'':'지도에서 타일을 선택하세요');
  el('cancel').hidden=state.origin==null;
  const full=state.lines.length>=maxRoutes;
  el('addRoute').disabled=full;
  el('addRoute').textContent=full?'경로 5개 사용 중':'새 경로 추가';
}
function fitLine(line){
  const tiles=line.result?.tiles??[line.from,line.to];
  atlas.fit(state.showBaseline&&line.baseline?[...tiles,...line.baseline.tiles]:tiles,true);
}
let comparison;
function showTileChanges(open){
  el('tileChanges').hidden=!open;
  el('routeDetails').setAttribute('aria-expanded',String(open));
  el('routeDetails').textContent=open?'접기':'상세';
}
function displayComparison(active){
  const view=routeSummary(active,comparison);
  el('currentKey').style.setProperty('--route-color',active?.color??colors[0]);
  el('baseLegend').hidden=!view.dashes;
  el('lineLabel').textContent=view.label;
  el('showBaseline').checked=state.showBaseline;
  el('comparison').hidden=!view.visible;
  const note=el('comparisonNote');
  if(view.highlight){
    const [before,after]=view.note.split(view.highlight);
    note.replaceChildren(before,node('strong',view.highlight),after);
  }else note.textContent=view.visible?view.note:'';
  el('routeDetails').hidden=!view.detail;
  el('tileChanges').textContent=view.detail;
  showTileChanges(false);
  el('pinnedLayout').hidden=!comparison.pinned;
  el('baselineTitle').textContent=comparison.title;
  const canPin=view.visible&&!comparison.pinned&&comparison.count>0;
  el('compareOptions').hidden=!canPin;
  if(!canPin)el('compareOptions').open=false;
  el('pinBaseline').disabled=!canPin;
  return view.note;
}
function revealMap(){
  if(!smallScreen.matches)return;
  const map=el('mapWrap'),rect=map.getBoundingClientRect();
  if(rect.top<0||rect.bottom>innerHeight)map.scrollIntoView({block:'start'});
}
function clearRouteFeedback(){
  el('routeFeedback').hidden=true;
  el('routeError').textContent='';
  for(const id of ['viewExisting','mapExisting']){
    el(id).hidden=true;
    el(id).onclick=null;
  }
}
function routeError(message,existing,viaMap){
  clearRouteFeedback();
  const source=viaMap?el('prompt'):el('routeError');
  if(!viaMap)el('routeFeedback').hidden=false;
  source.textContent=message;
  if(existing){
    const view=el(viaMap?'mapExisting':'viewExisting');
    view.hidden=false;
    view.textContent=(existing.slot+1)+'번 보기';
    view.onclick=()=>{
      selectLine(existing);
      (smallScreen.matches||viaMap?el('map'):el('routes').querySelector('[aria-pressed=true]')).focus({preventScroll:true});
    };
  }
  if(!viaMap)el('routeFeedback').scrollIntoView({block:'nearest'});
  return false;
}
function selectLine(line){
  clearRouteFeedback();
  activate(state,line);
  clearSelection();
  fitRequest=line.pending?revision:null;
  el('unitWarning').hidden=true;
  drawList();remember();fitLine(line);revealMap();
}
function routeRecovery(){
  const item=state.deleted;
  el('routeRecovery').hidden=!item;
  if(item){
    const {slot,from,to}=item.line;
    const message=(slot+1)+'번 '+label(from)+' → '+label(to)+' 삭제됨';
    if(el('deletedName').textContent!==message)el('deletedName').textContent=message;
  }else el('deletedName').textContent='';
}
function drawList(refreshPrompt=true){
  const previous=document.activeElement,oldRow=previous?.closest('#routes li');
  const rows=state.lines.map(line=>{
    const row=node('li'),focus=node('button'),remove=node('button','×');
    const name=label(line.from)+' → '+label(line.to);
    const info=line.pending?'계산 중':line.result?(line.result.tiles.length-1)+'칸':
      line.error?'계산 실패':'도달 불가';
    row.style.setProperty('--route-color',line.color);
    row.dataset.slot=line.slot;
    const title=node('b',name);
    focus.append(node('i',String(line.slot+1)),title);
    const change=line.change;
    if(change&&line.result&&change.status!=='same'){
      const delta=change.status!=='changed'?changeText(change):
        change.delta===0?'경로 변경':(change.delta>0?'+':'')+change.delta+'칸';
      const mark=node('span',delta);
      mark.className='delta';
      focus.append(mark);
    }
    focus.append(node('small',info));
    focus.setAttribute('aria-pressed',String(line.slot===state.active));
    focus.onclick=()=>selectLine(line);
    remove.setAttribute('aria-label',name+' 삭제');
    remove.onclick=()=>{
      clearSelection();removeLine(state,line);recalculate();
      el('restoreRoute').focus({preventScroll:true});
    };
    row.append(focus,remove);return row;
  });
  el('routes').replaceChildren(...rows);
  routeRecovery();
  if(oldRow){
    const row=rows.find(r=>r.dataset.slot===oldRow.dataset.slot);
    const target=row?.children[previous===oldRow.lastChild?1:0]??rows[0]?.firstChild??el('addRoute');
    target.focus({preventScroll:true});
  }
  el('routeCount').textContent=state.lines.length+' / '+maxRoutes;
  const active=state.lines.find(l=>l.slot===state.active);
  const note=displayComparison(active);
  const mobile=el('mobileRoute');
  el('mobileSummary').hidden=!active&&!state.board.history.length;
  el('mobileCount').hidden=!!active;
  mobile.hidden=!active;
  if(active){
    mobile.style.setProperty('--route-color',active.color);
    const name=label(active.from)+' → '+label(active.to);
    const delta=active.change?.delta;
    const info=comparison.identical&&active.result?(active.result.tiles.length-1)+'칸 · 고정한 배치와 동일':
      delta?note+' ('+(delta>0?'+':'')+delta+'칸)':note;
    mobile.setAttribute('aria-label',name+' 경로 보기 · '+info);
    mobile.replaceChildren(node('b',(active.slot+1)+'번 '+name),node('span',info));
  }
  unitControls();
  if(refreshPrompt)prompt();
  atlas.render();
}
function recalculate(){
  clearRouteFeedback();
  fitRequest=null;
  revision++;
  const current=layout(state.board);
  comparison=comparisonLayout(state.board,current,state.baseline);
  for(const l of state.lines)Object.assign(l,{pending:true,result:null,baseline:null,change:null,error:null});
  drawList();placements();detail();remember();
  worker.postMessage({revision,routes:state.lines.map(l=>[l.from,l.to]),units:state.lines.map(l=>l.unit),
    ...current,baseline:state.baseline??blankLayout(data())});
}
function addRoute(from,to,viaMap=false){
  if(from===to)return routeError('출발지와 다른 목표 도시를 선택하세요.',null,viaMap);
  const existing=state.lines.find(l=>l.from===from&&l.to===to);
  if(existing)return routeError('이미 '+(existing.slot+1)+'번에 있는 경로입니다.',existing,viaMap);
  const routes=state.lines.map(l=>[l.from,l.to]);
  try{validateRoutes(data(),[...routes,[from,to]]);}
  catch(err){return routeError(err.message,null,viaMap);}
  const line=makeLine(from,to);
  state.deleted=null;
  state.lines.push(line);activate(state,line);
  clearSelection();
  recalculate();revealMap();return true;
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
  clearRouteFeedback();
  if(tile===state.origin){el('prompt').textContent='출발지와 다른 목표를 선택하세요.';return;}
  if(!passable(data(),tile)){el('prompt').textContent='진입할 수 있는 목표 타일을 선택하세요.';return;}
  if(addRoute(state.origin,tile,true))fitRequest=revision;
}
function bind(){
  smallScreen.addEventListener('change',moveDock);
  moveDock();
  el('restrictions').ontoggle=()=>{positionTile();if(el('restrictions').open)showDock();};
  el('mobileUndo').onclick=()=>el('undo').click();
  for(const [kind,id] of directBuild)el(id).onclick=()=>install(kind);
  el('quickBuild').onclick=()=>install(+el('quickBuild').dataset.kind);
  el('mobileRoute').onclick=()=>{
    const line=state.lines.find(l=>l.slot===state.active);
    if(line)selectLine(line);
  };
  for(const id of ['originCity','targetCity'])el(id).onchange=()=>{clearRouteFeedback();prompt();};
  el('addRoute').onclick=()=>{
    const a=Number(el('originCity').value),b=Number(el('targetCity').value);
    if(addRoute(a,b))fitRequest=revision;
  };
  el('restoreRoute').onclick=()=>{
    const line=recoverLine(state);
    if(!line)return;
    clearSelection();recalculate();
    el('routes').querySelector('[data-slot="'+line.slot+'"] button')?.focus({preventScroll:true});
  };
  el('dismissRecovery').onclick=()=>{
    state.deleted=null;routeRecovery();
    (el('routes').querySelector('[aria-pressed=true]')??el('addRoute')).focus({preventScroll:true});
  };
  const cancel=()=>{
    clearRouteFeedback();state.origin=null;clearSelection();prompt();
    el('map').focus({preventScroll:true});
  };
  el('closeTile').onclick=()=>clearSelection(true);
  el('startRoute').onclick=()=>{
    clearRouteFeedback();state.origin=state.selected;
    closeTile(true);prompt();atlas.render();
  };
  el('openBuild').onclick=buildMenu;
  el('backTile').onclick=()=>openTile(true);
  el('cancel').onclick=cancel;
  window.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.defaultPrevented||el('dialog').open)return;
    if(!el('tilePopup').hidden){
      if(!el('buildMenu').hidden)openTile(true);
      else if(el('restrictions').open){
        el('restrictions').open=false;
        el('reasonTitle').focus({preventScroll:true});
      }else clearSelection(true);
    }else if(state.origin!=null)cancel();
    else if(document.activeElement===el('map'))clearSelection();
  });
  // A dock changes document height. Keep other tap targets in place until activation.
  function dismissOutside(e){
    if(!e.target.closest('#tilePopup,#map')&&!el('tilePopup').hidden)clearSelection();
  }
  document.addEventListener('pointerdown',e=>{if(!smallScreen.matches)dismissOutside(e);});
  document.addEventListener('click',e=>{if(smallScreen.matches)dismissOutside(e);},true);
  el('removeFacility').onclick=()=>{
    if(!state.board.remove(state.selected))return;
    closeTile(true);recalculate();
  };
  el('undo').onclick=()=>{
    if(!state.board.history.length)return;
    clearSelection();state.board.undo();recalculate();
  };
  el('resetPlan').onclick=()=>{
    if(!state.board.resetPlacements())return;
    clearSelection();recalculate();
    el('undo').focus({preventScroll:true});
  };
  el('routeDetails').onclick=()=>showTileChanges(el('tileChanges').hidden);
  el('pinBaseline').onclick=()=>{
    state.baseline=layout(state.board);recalculate();
    el('resetBaseline').focus({preventScroll:true});
  };
  el('resetBaseline').onclick=()=>{
    state.baseline=null;recalculate();
    (el('comparison').hidden?el('unitSummary'):el('compareSummary')).focus({preventScroll:true});
  };
  el('showBaseline').onchange=e=>{
    state.showBaseline=e.target.checked;
    atlas.render();remember();
  };
  el('zoomIn').onclick=()=>atlas.zoom(1.4);el('zoomOut').onclick=()=>atlas.zoom(1/1.4);
  el('fit').onclick=()=>atlas.fit([0,48399]);
  const options=regionOptions(data());
  el('regions').replaceChildren(...options.map(a=>new Option(a.label,a.label)));
  const moveTo=a=>{
    fitRequest=null;el('region').value=a.label;el('region').setCustomValidity('');
    cursor(a.center);atlas.go(a.center);
  };
  const jump=()=>{
    const value=el('region').value.trim();
    const found=options.filter(a=>a.name===value||a.label===value);
    if(!found.length){el('region').setCustomValidity('지역명을 확인하세요.');el('region').reportValidity();return;}
    if(found.length===1){moveTo(found[0]);return;}
    show('이동할 지역 선택',found.map(a=>{
      const button=node('button',a.label);button.className='region-choice';
      button.onclick=()=>{el('dialog').close();moveTo(a);el('map').focus({preventScroll:true});};
      return button;
    }));
  };
  for(const type of ['pointerdown','wheel','keydown'])el('mapWrap').addEventListener(type,()=>{fitRequest=null;},{capture:true});
  el('region').oninput=()=>el('region').setCustomValidity('');
  el('jump').onclick=jump;el('region').onkeydown=e=>{if(e.key==='Enter')jump();};
  el('close').onclick=()=>el('dialog').close();
  el('savePlan').onclick=()=>download(JSON.stringify(savePlan(state)),'삼국지14-전국배치.json');
  el('recover').onclick=()=>download(recovery,'삼국지14-복구원본.json');
  el('resumeSave').onclick=resumeSaving;
  el('openPlan').onclick=()=>el('planFile').click();
  el('planFile').onchange=async e=>{
    const f=e.target.files[0];e.target.value='';if(!f)return;
    try{if(f.size>250000)throw new Error('파일이 너무 큽니다.');loadPlan(JSON.parse(await f.text()));recalculate();el('fit').click();}
    catch(err){show('배치 불러오기 실패',[node('p',err.message)]);}
  };
  el('guide').onclick=()=>show('전국 지도 사용 안내',[
    node('p','타일을 누르고 경로 시작을 선택한 뒤 목표 타일을 누르세요. 경로는 다섯 개까지 추가할 수 있고, 목록에서 경로를 누르면 해당 구간을 확대합니다.'),
    node('p','평지·가도·모래에서는 시설 목록에서 고르거나 최근에 놓은 시설을 바로 설치하세요. 처음에는 토성을 제안합니다. 저산·중산에서는 망대와 낙석을, 대하에서는 철쇄와 화선을 바로 설치합니다.'),
    node('p','확대 지도에서 무늬와 표시가 없는 칸에는 시설을 놓을 수 있습니다. 색으로 지형을 구분하고, 타일을 누르면 지형명과 시설 한도를 확인할 수 있습니다. 빗금은 건설할 수 없는 지형입니다.'),
    terrainPalette(),
    node('p','함정이 있는 칸에서는 다른 시설로 교체하거나 삭제할 수 있습니다. 시설 목록에서 Esc를 누르면 타일 메뉴로 돌아갑니다.'),
    node('p','타일 오른쪽 위의 점(·)은 일부 시설 제한, 가로선(−)은 지역 한도 도달, ×는 주변 시설 등으로 모두 막힌 빈칸을 뜻합니다. 타일을 선택하면 소속 지역의 경계와 시설 수를 확인할 수 있습니다.'),
    node('p','제한 사유가 적힌 줄을 펼치면 건설할 수 없는 시설과 이유가 보입니다. 지역 찾기에서 이름이 같으면 좌표를 확인하고 고르세요.'),
    node('p','시설 되돌리기는 마지막 시설 편집을 취소합니다. 삭제한 경로는 목록의 복구 버튼으로 되살립니다. 새 경로를 추가하거나 또 삭제하거나 배치를 다시 불러오면 이전 복구 안내가 사라집니다.'),
    node('p','시설을 놓으면 시설이 없을 때와 자동으로 비교합니다. 현재 경로는 실선입니다. 선택한 경로가 달라지면 지도 아래 범례에서 비교할 경로를 점선으로 켜고 끌 수 있습니다. 거리 비교는 그대로 유지됩니다.'),
    node('p','두 배치를 비교하려면 ‘다른 배치와 비교’를 열어 현재 배치를 고정한 뒤 시설을 바꾸세요. 모든 경로에 같은 배치가 적용됩니다. ‘고정 해제’를 누르면 현재 시설을 유지하고 다시 시설이 없을 때와 비교합니다.'),
    node('p','배치 목록에서 저장으로 파일을 내려받고 로드로 불러옵니다. 초기화는 현재 시설만 모두 지웁니다. 경로와 부대 조건, 고정한 배치는 유지되며 시설 되돌리기 한 번으로 복원할 수 있습니다.'),
    node('p','같은 부대 조건으로 두 배치를 계산합니다. 이동 칸 수가 같아도 지나가는 타일은 달라질 수 있습니다. 거리가 바뀌면 ‘상세’에서 새로 지나는 타일 수를 확인하세요. 이동 칸 수는 소요일과 다릅니다.'),
    node('p','드래그로 이동하고 두 손가락이나 휠, ＋·−로 확대하세요. 지도에 키보드 초점을 두면 방향키로 타일을 고르고 Enter로 지정합니다. 경로와 배치는 이 브라우저에 자동 저장됩니다.')]);
}
async function start(){
  const response=await fetch('./data/world.json');
  if(!response.ok)throw new Error('지도 자료를 읽을 수 없습니다.');
  const world=await response.json();
  state.board=emptyBoard(openWorld(world));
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
  let stored=null;
  try{
    stored=localStorage.getItem(storageKey)??localStorage.getItem(legacyKey);
    if(stored!==null){
      const p=JSON.parse(stored);
      loadPlan(p);
      // v5 saved a pristine world on first visit, even if the visitor made no plan.
      if(p.version===5&&!p.routes.length&&!p.plan.length&&!p.removedWalls.length)emptyBoard(state.board);
    }
  }catch{pauseSaving(stored);}
  atlas=new Atlas(el('map'),()=>state,pick,hover,cursor,updateMapUI,clearSelection);
  worker=new Worker(new URL('./world-worker.mjs?v=12',import.meta.url),{type:'module'});
  const fail=msg=>{for(const l of state.lines){l.pending=false;l.error=msg;}drawList();el('prompt').textContent=msg;};
  worker.onerror=()=>fail('계산기를 시작할 수 없습니다. 페이지를 다시 열어 주세요.');
  worker.onmessage=({data:reply})=>{
    if(reply.revision!==revision)return;
    if(reply.error){fail(reply.error);return;}
    reply.results.forEach((result,i)=>Object.assign(state.lines[i],result,{pending:false}));
    if(fitRequest===revision){
      const line=state.lines.find(l=>l.slot===state.active);
      if(line)fitLine(line);
      fitRequest=null;
    }
    // Keep target feedback visible while an earlier route finishes calculating.
    drawList(false);
  };
  worker.postMessage({world});bind();atlas.fit([0,48399]);recalculate();
}
start().catch(err=>{el('prompt').textContent='지도를 열 수 없습니다. '+err.message;});
