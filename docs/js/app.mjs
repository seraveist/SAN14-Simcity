import {Board} from './board.mjs';
import {Atlas} from './map.mjs';
import {byId as el,tileXY,exampleBoard,entries,replay,matchCase,reasons,unzip,hash,boardHash} from './data.mjs';

const state={board:null,mode:'demo',route:'광릉 → 건업',base:null,result:null,selected:null,kind:5,who:0,overlay:false};
let catalog,atlas,worker=null,serial=0,revision=0,computing=false,queued=false,loadVersion=0;
const pending=new Map();
const datasetId='ce-ko-1.0.2-gwangneung-v1';
const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const option=(value,text)=>new Option(text,value);
const notify=text=>{el('status').textContent=text;};
const show=(title,body)=>{el('dialogTitle').textContent=title;el('dialogBody').replaceChildren(...body);if(!el('dialog').open)el('dialog').showModal();};
const close=()=>el('dialog').close();
function memoryKey(){return 'san14-simcity:'+datasetId+':'+state.mode;}
function planFile(){return {version:1,map:datasetId,mode:state.mode,route:state.route,plan:entries(state.board)};}
function remember(){try{localStorage.setItem(memoryKey(),JSON.stringify(planFile()));}catch{/* Storage can be disabled. */}}
function parsePlan(p,mode=state.mode){
  if(!p||p.version!==1||p.map!==datasetId||p.mode!==mode||!Object.hasOwn(catalog.units,p.route))
    throw new Error('지도 종류 또는 배치 파일 버전이 다릅니다.');
  return replay(state.board.data,p.plan);
}
function restore(){
  try{const p=JSON.parse(localStorage.getItem(memoryKey()));if(p){
    const board=parsePlan(p);state.board=board;state.route=p.route;
  }}catch{/* A stale plan must not prevent opening the atlas. */}
}
function refreshControls(){
  const d=state.board.data;
  el('route').replaceChildren(...Object.keys(catalog.units).map(n=>option(n,n)));el('route').value=state.route;
  el('builder').replaceChildren(...d.builders.map((b,i)=>option(i,b.city+' · '+b.name)));el('builder').value=state.who;
  el('facility').replaceChildren(...d.facilities.slice(3,18).map((f,i)=>option(i+3,f.name)));el('facility').value=state.kind;
  const active=new Set(d.tiles.map(t=>t[1]));
  el('regions').replaceChildren(...d.areas.filter((a,i)=>active.has(i)&&a.valid).sort((a,b)=>a.name.localeCompare(b.name,'ko')).map(a=>option(a.name,a.name)));
  el('source').textContent=state.mode==='local'?'내 지도':'예제 지도';
  el('connect').textContent=state.mode==='local'?'내 지도 연결됨':'내 지도 연결';
}
function detail(){
  const {board:b,selected:t,kind:k,who:w}=state; const d=b.data;
  el('count').textContent=b.plan.length;el('empty').hidden=Boolean(b.plan.length);el('undo').disabled=!b.plan.length;
  el('items').replaceChildren(...b.plan.map((p,i)=>{
    const li=node('li'),btn=node('button'),right=node('span',d.builders[p.who].name+' · '+tileXY(p.tile).join(', '));
    btn.append(node('b',(i+1)+'. '+d.facilities[p.kind].name),right);
    btn.onclick=()=>{pick(p.tile);atlas.go(p.tile);};li.append(btn);return li;
  }));
  el('reasons').replaceChildren();el('place').disabled=true;
  if(t==null){el('tileTitle').textContent='타일 선택';el('coords').textContent='';el('tileInfo').textContent='지도에서 시설을 놓을 칸을 고르세요.';el('quotaBox').hidden=true;return;}
  const tile=d.tiles[t],a=d.areas[tile[1]],used=b.usage[tile[1]];
  el('tileTitle').textContent=a.valid?a.name:'지역 밖';el('coords').textContent=tileXY(t).join(', ');
  const existing=b.kind[t]?d.facilities[b.kind[t]].name:'빈 타일';
  const why=reasons(b,t,k,w);
  el('tileInfo').textContent=d.terrain_names[tile[0]]+' · '+existing+(why.length?' · 건설 불가':' · 건설 가능');
  el('quotaBox').hidden=!a.valid;el('quota').textContent=used+' / '+a.cap;
  el('quotaBar').style.width=(a.cap?Math.min(100,used/a.cap*100):100)+'%';
  el('remaining').textContent='기존 '+b.baseUsage[tile[1]]+' · 계획 +'+(used-b.baseUsage[tile[1]])+' · 남은 수량 '+Math.max(0,a.cap-used);
  el('reasons').replaceChildren(...why.map(msg=>node('li',msg)));el('place').disabled=!!why.length;
}
function pick(tile){
  if(tile==null||!state.board.data.tiles[tile][0])return;
  state.selected=tile;detail();atlas.render();
}
function hover(tile){
  const t=state.board.data.tiles[tile];
  el('hover').textContent=tile!=null&&t?.[0]?state.board.data.areas[t[1]].name+' · '+state.board.data.terrain_names[t[0]]+'  ('+tileXY(tile).join(', ')+')':'타일을 선택하세요';
}
function result(value,message){
  state.result=value;
  el('days').textContent=value?value.days:'–';el('moves').textContent=value?value.tiles.length-1:'–';
  el('resultNote').textContent=message;atlas.render();
}
function describe(r){
  if(!r)return '도달할 수 있는 경로가 없습니다.';
  const b=state.base,delta=r.days-b.days;
  if(!state.board.plan.length)return '기본 배치 기준';
  const same=b.tiles.length===r.tiles.length&&r.tiles.every((t,i)=>b.tiles[i]===t);
  return (same?'기준 경로 유지':'우회 경로')+' · '+(delta===0?'소요일 동일':(delta>0?'+':'')+delta+'일');
}
function makeWorker(){
  const wr=new Worker(new URL('./worker.js',import.meta.url));
  wr.onmessage=({data})=>{
    const p=pending.get(data.id);if(!p)return;pending.delete(data.id);clearTimeout(p.timer);
    if(data.type==='error')p.reject(new Error(data.message));else p.resolve(data.result);
  };
  wr.onerror=e=>{for(const [i,p] of pending)if(p.wr===wr){clearTimeout(p.timer);p.reject(new Error(e.message||'계산 엔진 시작 실패'));pending.delete(i);}};
  return wr;
}
function request(wr,data){
  return new Promise((resolve,reject)=>{
    const id=++serial,timer=setTimeout(()=>{pending.delete(id);reject(new Error('계산 시간이 초과되었습니다. 지도를 다시 연결하세요.'));},30000);
    pending.set(id,{wr,resolve,reject,timer});wr.postMessage({...data,id});
  });
}
async function drain(){
  if(computing)return;computing=true;
  try{
    while(queued){
      queued=false;const id=revision;
      try{
        const r=await request(worker,{type:'route',unit:catalog.units[state.route],plan:state.board.plan.map(p=>({...p}))});
        if(id===revision)result(r,describe(r));
      }catch(err){if(id===revision)result(null,'계산 실패 · '+err.message);}
    }
  }finally{computing=false;}
}
function update(fit=false){
  revision++;
  state.base=catalog.cases.find(c=>c.name===state.route);
  el('route').value=state.route;
  el('unit').textContent=(catalog.units[state.route][0]===3001?'라비':'하후연')+' 1,000명　·　장사 / 몽충';
  detail();
  if(state.mode==='local'){
    result(null,'현재 배치로 계산 중…');queued=true;drain();
  }else{
    const exact=matchCase(catalog.cases,state.route,entries(state.board));
    result(exact||null,exact?describe(exact):'이 조합은 내 지도 연결 후 계산됩니다. 점선은 기준 경로입니다.');
  }
  if(fit)atlas.fit(state.base.tiles);
  remember();
}
function applyExample(c){
  try{state.board=replay(state.board.data,c.plan);state.selected=c.plan.length?c.plan.at(-1)[0]:null;
    close();update(true);notify('예제 배치를 적용했습니다.');}catch(e){notify(e.message);}
}
function examples(){
  const group=node('div');group.className='examples';
  for(const c of catalog.cases.filter(c=>c.route===state.route)){
    const btn=node('button');btn.append(node('b',c.name===state.route?'기본 배치':c.name),node('span',c.days+'일 · '+(c.tiles.length-1)+'칸'));
    btn.onclick=()=>applyExample(c);group.append(btn);
  }
  show('예제 배치',[node('p','선택한 예제로 현재 배치를 교체합니다.'),group]);
}
async function connect(fileList){
  const token=++loadVersion;let next=null;
  try{
    const files=Array.from(fileList),map=files.find(f=>f.name==='board.json.gz'),snapshot=files.find(f=>f.name==='preview.bin.gz');
    if(!map||!snapshot)throw new Error('board.json.gz와 preview.bin.gz를 함께 선택하세요.');
    notify('로컬 지도와 계산 기록을 확인하고 있습니다.');
    const bytes=await unzip(map,805421);
    if(await hash(bytes)!==boardHash)throw new Error('지원하는 CE 1.0.2 지도 파일과 다릅니다.');
    const data=JSON.parse(new TextDecoder().decode(bytes));
    next=makeWorker();await request(next,{type:'load',file:snapshot});if(token!==loadVersion){next.terminate();return;}
    const preserved=entries(state.board);
    let b;try{b=replay(data,preserved);}catch{throw new Error('예제 배치가 내 지도의 조건과 다릅니다. 배치를 저장한 뒤 기본 배치로 바꾸고 다시 연결하세요.');}
    if(worker){
      for(const [i,p] of pending)if(p.wr===worker){clearTimeout(p.timer);p.reject(new Error('계산 기록 변경'));pending.delete(i);}
      worker.terminate();
    }
    worker=next;next=null;
    state.mode='local';state.board=b;
    if(!preserved.length)restore();refreshControls();update(true);
    notify('내 지도에서 임의 배치 경로를 계산합니다. 파일은 이 브라우저에서만 사용합니다.');
  }catch(err){next?.terminate();if(token===loadVersion)notify('연결 실패 · '+err.message);}
}
function chooseLocal(){
  const btn=node('button','두 파일 선택');btn.className='primary';btn.onclick=()=>{close();el('localFiles').click();};
  show('내 지도 연결',[node('p','CE 1.0.2 지도 기록인 board.json.gz와 preview.bin.gz를 함께 선택하세요. 전체 지도 343개 지역에서 임의 배치의 경로를 계산합니다.'),node('p','두 파일은 브라우저 안에서 읽습니다. 페이지를 다시 열면 계산 파일을 다시 선택해 주세요.'),btn]);
}
function bind(){
  el('route').onchange=e=>{state.route=e.target.value;update(true);};
  el('builder').onchange=e=>{state.who=Number(e.target.value);detail();atlas.render();};
  el('facility').onchange=e=>{state.kind=Number(e.target.value);detail();atlas.render();};
  for(const [id,val] of [['terrainLayer',false],['buildLayer',true]])el(id).onclick=()=>{
    state.overlay=val;el('terrainLayer').setAttribute('aria-pressed',String(!val));el('buildLayer').setAttribute('aria-pressed',String(val));
    el('layerKey').hidden=!val;atlas.render();
  };
  el('place').onclick=()=>{try{state.board.add(state.selected,state.kind,state.who);update();notify('가상 시설을 배치했습니다.');}catch(e){notify(e.message);}};
  el('undo').onclick=()=>{state.board.undo();update();notify('마지막 배치를 취소했습니다.');};
  el('fit').onclick=()=>atlas.fit((state.result||state.base).tiles);el('zoomIn').onclick=()=>atlas.zoom(1.25);el('zoomOut').onclick=()=>atlas.zoom(.8);
  function jump(){const a=state.board.data.areas.find(a=>a.valid&&a.name===el('region').value.trim());
    if(!a||!state.board.data.tiles[a.center]?.[0]){notify('표시 중인 지도에서 찾을 수 있는 지역명을 선택하세요.');return;}pick(a.center);atlas.go(a.center);}
  el('jump').onclick=jump;el('region').onkeydown=e=>{if(e.key==='Enter')jump();};
  el('examples').onclick=examples;el('close').onclick=close;el('connect').onclick=chooseLocal;
  el('localFiles').onchange=e=>{const list=Array.from(e.target.files);e.target.value='';if(list.length)connect(list);};
  el('savePlan').onclick=()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify(planFile(),null,2)],{type:'application/json'}));
    const a=node('a');a.href=url;a.download='삼국지14-건설배치.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
    notify('배치 파일을 저장했습니다.');
  };
  el('openPlan').onclick=()=>el('planFile').click();
  el('planFile').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';if(!file)return;
    try{if(file.size>250000)throw new Error('파일이 너무 큽니다.');const p=JSON.parse(await file.text()),b=parsePlan(p);
      state.board=b;state.route=p.route;state.selected=null;update(true);notify('저장한 배치를 불러왔습니다.');
    }catch(err){notify('불러오기 실패 · '+err.message);}
  };
  el('guide').onclick=()=>show('지도 사용 안내',[
    node('p','출진 경로를 고른 뒤 예제 배치에서 토성이나 철쇄가 경로를 어떻게 바꾸는지 비교하세요.'),
    node('p','지도를 드래그해 이동하고 휠 또는 ＋·− 버튼으로 확대합니다. 타일을 선택하면 시설 수와 건설 불가 이유가 표시됩니다.'),
    node('p','예제 지도는 세 도시 주변의 지형과 고정된 예제 조건을 사용합니다. 실제 지도 전체와 자유 배치 경로는 내 지도 연결에서 열 수 있습니다.'),
    node('p','배치는 이 브라우저에 자동 보관됩니다. 다른 기기로 가져가려면 배치 저장과 불러오기를 사용하세요.')]);
}
async function start(){
  const read=async path=>{const r=await fetch(path);if(!r.ok)throw new Error('지도 자료를 가져오지 못했습니다.');return r.json();};
  const [example,routes]=await Promise.all([read('./data/demo.json'),read('./data/routes.json')]);
  catalog=routes;state.board=exampleBoard(example);restore();refreshControls();
  atlas=new Atlas(el('map'),()=>state,pick,hover);bind();update(true);
  notify('예제 지도 · 드래그로 이동하고 타일을 눌러 건설 조건을 확인하세요.');
}
start().catch(e=>notify('지도 열기 실패 · '+e.message));
