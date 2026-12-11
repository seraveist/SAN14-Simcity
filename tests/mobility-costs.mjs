// Research only: no cost model here is used by the public application.
import {data,finder,cases,pairedCases,traitFreeCases,search,compare,costs,transition,tile,xy,sum} from './route-conditions.mjs';
const known=[...pairedCases.map(c=>({...c,identityEvidence:'screen'})),...traitFreeCases];
const isWater=t=>t===14||t===24;
const raw=[0,2.25,1.5,3,3.75,4.5,5.25,7.5,4.5,5.25,6,3.75,3.75,4,3,1.5,1.5,1.5,1.5,0,0,0,0,0,2.5];
const rounders={floor:Math.floor,round:Math.round,ceil:Math.ceil,exact:v=>v};
const models=[];
// Sensitivity families, not claimed game formulas. Constants are explicitly swept.
for(let n=50;n<=100;n++) {
 const exponent=n/100;
 models.push({id:`power-${exponent}`,cost:m=>a=>Math.round(costs[a]*(isWater(a)?1:(21/m)**exponent))});
}
for(let offset=0;offset<=15;offset++) {
 models.push({id:`offset-${offset}`,cost:m=>a=>Math.round(costs[a]*(isWater(a)?1:(21+offset)/(m+offset)))});
}
for(let wetDelta=0;wetDelta<=4;wetDelta++) {
 models.push({id:`wet-plus-${wetDelta}`,cost:m=>a=>Math.round((costs[a]+(a===4?wetDelta:0))*(isWater(a)?1:21/m))});
}
for(const rounding of ['floor','round','ceil','exact']) {
 const round=rounders[rounding];
 models.push({id:'scaled-'+rounding,cost:(m)=>(a)=>round(costs[a]*(isWater(a)?1:21/m))});
 for(const naval of [20,21,22,23,24,25,26,27,28,30]) {
  models.push({id:`raw120-${rounding}-water${naval}`,cost:(m)=>(a)=>Math.max(1,round(120*raw[a]/(isWater(a)?naval:m)))});
  for(const waterState of ['source','destination']) {
   models.push({id:`raw120-${rounding}-water${naval}-${waterState}`,cost:(m)=>(a,b)=>Math.max(1,round(120*raw[b]/(isWater(waterState==='source'?a:b)?naval:m)))});
  }
 }
}
for(const extra of [0.5,1,2,3,4]) {
 models.push({id:`scaled-change${extra}`,cost:(m)=>(a,b)=>Math.round(costs[a]*(isWater(a)?1:21/m))+(a===b?0:extra)});
}
for(const rounding of ['floor','round','ceil','exact']) {
 const round=rounders[rounding];
 for(const waterState of ['source','destination','either']) {
  models.push({id:`transition-${rounding}-${waterState}`,cost:(m)=>(a,b)=>round(transition(a,b)*((waterState==='source'?isWater(a):waterState==='destination'?isWater(b):isWater(a)||isWater(b))?1:21/m))});
 }
 for(const factor of [0.25,0.5,1]) {
  models.push({id:`scaled-slow-entry${factor}-${rounding}`,cost:(m)=>{
   const c=a=>round(costs[a]*(isWater(a)?1:21/m));
   return (a,b)=>c(a)+factor*Math.max(0,c(b)-c(a));
  }});
 }
}
function evaluate(model,c,m=c.landMobility){
 const step=model.cost(m),path=search(c.start,c.goal,c.blocked,step);
 return {...compare(c,path),observedMoves:c.observed.length-1,
  observedCost:sum(c.observed,step),predictedCost:path?sum(path,step):null};
}
const rows=models.map(model=>{
 const observationResults=known.map(c=>({...evaluate(model,c),identityEvidence:c.identityEvidence,landMobility:c.landMobility}));
 const old=cases.slice(0,21).map(c=>evaluate(model,c,21));
 return {id:model.id,confirmed:observationResults.filter(r=>r.identityEvidence==='screen'&&r.match).length,
 context:observationResults.filter(r=>r.identityEvidence==='context'&&r.match).length,
 ceMatches:old.filter(r=>r.match).length,ceLost:old.filter((r,i)=>!r.match&&i!==6).map(r=>r.id),
 observations:observationResults};
});
const selected=new Set(['scaled-round','raw120-floor-water21','transition-round-source','scaled-change1','power-0.75','offset-7','wet-plus-3']);
const legacyBaseline=cases.map(c=>compare(c,finder.search(c.start,c.goal,c.blocked)?.tiles));
const families={
  inverse:rows.filter(r=>r.id.startsWith('scaled-')&&!r.id.includes('change')&&!r.id.includes('slow')),
  publishedConsumption:rows.filter(r=>r.id.startsWith('raw120-')),
  transition:rows.filter(r=>r.id.startsWith('transition-')),
  constantChange:rows.filter(r=>r.id.startsWith('scaled-change')),
  slowEntry:rows.filter(r=>r.id.startsWith('scaled-slow')),
  nonlinearSensitivity:rows.filter(r=>r.id.startsWith('power-')||r.id.startsWith('offset-')),
  wetSensitivity:rows.filter(r=>r.id.startsWith('wet-plus-')),
};
const detailed=rows.filter(r=>selected.has(r.id)).map(row=>{
 const model=models.find(m=>m.id===row.id);
 return {...row,ceCases:cases.slice(0,21).map(c=>evaluate(model,c,21)),
  legacyHabi:cases.slice(21).map(c=>evaluate(model,c,21))};
});
console.log(JSON.stringify({
 note:'Research selection is not independent validation. Old CE mobility is not recorded: m=21 is a fixed comparison assumption, never selected by city. Mixed historical Habi units are not assigned profiles retrospectively.',
 baseline:{ce:legacyBaseline.slice(0,21).filter(r=>r.match).length,habi:legacyBaseline.slice(21).filter(r=>r.match).length},
 counts:{models:rows.length,confirmedObservations:known.filter(c=>c.identityEvidence==='screen').length,contextualObservations:1},
 families:Object.fromEntries(Object.entries(families).map(([id,group])=>[id,{models:group.length,bestConfirmed:Math.max(...group.map(r=>r.confirmed)),bestCE:Math.max(...group.map(r=>r.ceMatches))}])),
 candidates:rows.map(({observations,...row})=>({...row,failedObservations:observations.filter(r=>!r.match).map(r=>r.id)})),
 detailed,
},null,2));
