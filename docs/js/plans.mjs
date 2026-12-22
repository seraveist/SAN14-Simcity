import {entries,replay,tileXY} from './data.mjs?v=14';
import {maxRoutes,validateRoutes} from './world.mjs?v=14';
import {normalizeUnit} from './mobility.mjs?v=11';

export const storageKey='san14-simcity:public-world:v2';
export const legacyKey='san14-simcity:ce-ko-1.0.2-gwangneung-v1:demo';
export const blankLayout=data=>({plan:[],removedWalls:[...data.referenceWalls]});
export function emptyBoard(board){
  board.setReferenceWalls(false);
  board.history.length=0;
  return board;
}
export function layout(board){
  // Keep the last placement on each tile, in its original order. Undo stays in memory.
  const list=entries(board),last=new Map(list.map(([tile],i)=>[tile,i]));
  return {plan:list.filter(([tile],i)=>last.get(tile)===i),removedWalls:[...board.removedWalls]};
}

export function savePlan({board,lines,active,newUnit,baseline,showBaseline}){
  return {version:6,map:'ce-world-1',...layout(board),baseline,showBaseline,routes:lines.map(l=>[l.from,l.to]),
    units:lines.map(l=>l.unit),slots:lines.map(l=>l.slot),activeSlot:active,newUnit};
}

// Validate everything before the caller replaces the current session.
export function readPlan(data,p){
  let routes;
  if(p?.version===1 && p.map==='ce-ko-1.0.2-gwangneung-v1' && p.mode==='demo' && typeof p.route==='string'){
    routes=[p.route.split(' → ').map(name=>data.cities.find(city=>city.name===name)?.center)];
  }else if((p?.version===2||[3,4,5,6].includes(p?.version)&&Array.isArray(p.removedWalls)) && p.map==='ce-world-1'){
    routes=p.routes;
  }else throw new Error('전국 지도용 배치 파일을 선택하세요.');
  const checked=validateRoutes(data,routes);
  if(p.version>=5&&(!Array.isArray(p.units)||p.units.length!==checked.length))throw new Error('경로별 부대 조건을 확인하세요.');
  const units=checked.map((_,i)=>normalizeUnit(p.version>=5?p.units[i]:undefined));
  const next=normalizeUnit(p.version>=5?p.newUnit:undefined);
  const slots=p.version>=5&&p.slots!==undefined?p.slots:checked.map((_,i)=>i);
  if(!Array.isArray(slots)||slots.length!==checked.length||new Set(slots).size!==slots.length||
     slots.some(s=>!Number.isInteger(s)||s<0||s>=maxRoutes))throw new Error('경로 번호를 확인하세요.');
  const matching=units.findIndex(u=>JSON.stringify(u)===JSON.stringify(next));
  const active=p.version>=5&&p.activeSlot!==undefined?p.activeSlot:slots[matching]??slots[0]??-1;
  if(slots.length?!slots.includes(active):active!==-1)throw new Error('선택한 경로 번호를 확인하세요.');
  const board=replay(data,p.plan,p.version>=3?p.removedWalls:[]);
  let baseline=null;
  if(p.version===6){
    if(typeof p.showBaseline!=='boolean'||(p.baseline!==null&&!Array.isArray(p.baseline?.removedWalls)))
      throw new Error('비교 기준을 확인하세요.');
    if(p.baseline)baseline=layout(replay(data,p.baseline.plan,p.baseline.removedWalls));
    // Removed reference tiles in v6 are initial state, not five pending undo operations.
    board.history=board.history.filter(a=>a.type!=='removeWall');
  }
  return {board,active,newUnit:next,baseline,showBaseline:p.version<6||p.showBaseline,
    lines:checked.map(([from,to],i)=>({from,to,slot:slots[i],unit:units[i]}))};
}

export function regionOptions(data){
  const areas=data.areas.filter(a=>a.valid),names=new Map();
  for(const a of areas)names.set(a.name,(names.get(a.name)??0)+1);
  return areas.map(a=>{
    const type=['지역','도시','관문'][data.tiles[a.center][3]]??'지역';
    const label=names.get(a.name)>1?a.name+' · '+type+' ('+tileXY(a.center).join(', ')+')':a.name;
    return {...a,label};
  });
}
