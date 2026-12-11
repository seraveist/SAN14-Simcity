// Research runner. Run from the repository with node tests/route-conditions.mjs.
// Every model uses the same search and applies its costs at every coordinate.
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {Pathfinder, distance} from '../docs/js/search.mjs';
import {openWorld, cityAt} from '../docs/js/world.mjs';
const read = file => JSON.parse(fs.readFileSync(new URL(file, import.meta.url), 'utf8'));
const board = openWorld(read('../docs/data/world.json'));
const finder = new Pathfinder(board);
const {data} = board;
const movement = read('../docs/data/movement.json');
const recorded = read('./support/wuyi-game-observations.json');
const unitComparison = read('./support/wuyi-unit-comparison.json');
const traitFreeComparison = read('./support/wuyi-trait-free-comparison.json');
const reference = read('./reference.json');
const extra = read('./support/routes.json');
const layout = name => read('../planning/field-layouts/' + name + '.json');
const wuyi = layout('wuyi-only'), river = layout('wuyi-haixi-checks'), west = layout('tangyi-west');
const tile = ([x,y]) => y*220+x;
const xy = t => [t%220, Math.floor(t/220)];
const costs = [0,11,7,14,18,14,17,36,14,17,19,12,18,22,14,7,7,7,7,0,0,0,0,0,14];
const indices = new Map(movement.terrain.map((t,i) => [t,i]));
const transition = (a,b) => movement.transitions.standard[indices.get(a)][indices.get(b)];

class Queue {
  constructor() { this.items = []; this.sequence = 0; }
  before(a,b) { return a.priority < b.priority || a.priority === b.priority && a.order < b.order; }
  add(tile,cost,priority) {
    const item = {tile,cost,priority,order:this.sequence++};
    let index = this.items.length;
    this.items.push(item);
    while (index > 0) {
      const parent = (index-1)>>1;
      if (!this.before(item,this.items[parent])) break;
      this.items[index] = this.items[parent];
      index = parent;
    }
    this.items[index] = item;
  }
  take() {
    const first = this.items[0], last = this.items.pop();
    if (this.items.length) {
      let index = 0;
      while (2*index+1 < this.items.length) {
        let child = 2*index+1;
        if (child+1 < this.items.length && this.before(this.items[child+1],this.items[child])) child++;
        if (!this.before(this.items[child],last)) break;
        this.items[index] = this.items[child];
        index = child;
      }
      this.items[index] = last;
    }
    return first;
  }
}

function search(start,goal,blocked,stepCost) {
  if (blocked.has(start) || blocked.has(goal)) return null;
  const startCity = cityAt(data,start), goalCity = cityAt(data,goal);
  const best = new Float64Array(data.tiles.length);
  const next = new Int32Array(data.tiles.length);
  best.fill(Infinity); best[goal] = 0;
  const queue = new Queue();
  queue.add(goal,0,0);
  while (queue.items.length) {
    const current = queue.take();
    if (current.cost !== best[current.tile]) continue;
    if (current.tile === start) {
      const path = [start];
      while (path.at(-1) !== goal) path.push(next[path.at(-1)]);
      return path;
    }
    for (const predecessor of finder.edges[current.tile]) {
      if (blocked.has(predecessor)) continue;
      const city = cityAt(data,predecessor);
      if (city !== null && city !== startCity && city !== goalCity) continue;
      const cost = current.cost + stepCost(data.tiles[predecessor][0],data.tiles[current.tile][0]);
      if (cost >= best[predecessor]) continue;
      best[predecessor] = cost;
      next[predecessor] = current.tile;
      // All tested edge costs are >= 1, so this estimate is admissible.
      queue.add(predecessor,cost,cost+distance(predecessor,start));
    }
  }
  return null;
}

const cases = [...reference.cases,...extra.checks].map((row,i) => ({
  id:'CE-'+(i+1), start:row.tiles[0], goal:row.tiles.at(-1),
  observed:row.tiles, full:true, blocked:finder.blocks(row.plan),
}));
for (const [i,[observation,plan]] of [
  [recorded.before,{}],[recorded.after,wuyi],
  ...recorded.riverTargets.map(row => [row,river]),
  ...recorded.tangyiTargets.map(row => [row,west]),
].entries()) {
  const observed = (observation.tiles ?? observation.visibleTiles).map(tile);
  cases.push({
    id:'H-'+i, start:18225, goal:observation.goal ? tile(observation.goal) : observed.at(-1),
    observed, full:!!observation.tiles, blocked:finder.blocks(plan.plan ?? [],plan.removedWalls ?? []),
  });
}
const models = [
  {id:'shared', description:'현재 공통 지형 비용', step:a=>costs[a]},
  {id:'water10percent', description:'대하 기동 +10%와 내림만 가정', step:a=>a===14 ? Math.floor(costs[a]/1.1) : costs[a]},
  {id:'circleRatio', description:'육상 비용에 장사18/방원13 비율을 적용하고 반올림한 가설',
    step:a=>Math.round(costs[a]*([14,24].includes(a)?1:18/13))},
  {id:'transitions', description:'기존 표본의 현재 지형→다음 지형 비용', step:transition},
  {id:'transitionSand', description:'전환 표의 모래 진입 비용을 2 줄인 미검증 후보',
    step:(a,b)=>transition(a,b)-(b===3?2:0)},
  {id:'fitted28', description:'모래 -2, 대하 -4, 평지↔모래 +4의 미검증 적합 후보',
    step:(a,b)=>transition(a,b)-(b===3?2:b===14?4:0)+((a===1&&b===3||a===3&&b===1)?4:0)},
];
function compare(observation,path) {
  const offset = observation.full ? 0 : path?.indexOf(observation.observed[0]);
  const match = !!path && offset >= 0 &&
    (!observation.full || path.length === observation.observed.length) &&
    observation.observed.every((t,i)=>path[offset+i]===t);
  return {id:observation.id, goal:xy(observation.goal), match, moves:path ? path.length-1 : null};
}
// Keep the baseline identical to the public engine, including its heuristic.
const run = (model,start,goal,blocked) => model.id === 'shared'
  ? finder.search(start,goal,blocked)?.tiles ?? null
  : search(start,goal,blocked,model.step);
const results = models.map(model => {
  const rows = cases.map(c=>compare(c,run(model,c.start,c.goal,c.blocked)));
  return {
    id:model.id, description:model.description,
    ceMatches:rows.slice(0,21).filter(r=>r.match).length,
    habiMatches:rows.slice(21).filter(r=>r.match).length,
    cases:rows,
  };
});
const targets = [
  {label:'A',goal:[192,91]}, {label:'B',goal:[192,92]},
  {label:'C',goal:[187,93]}, {label:'D',goal:[189,93]},
].map(target=>({
  ...target, terrain:data.terrain_names[data.tiles[tile(target.goal)][0]],
  predictions:models.filter(m=>['shared','circleRatio','fitted28'].includes(m.id)).map(model=>{
    const path=run(model,18225,tile(target.goal),finder.blocks(wuyi.plan));
    return {
      model:model.id, moves:path.length-1,
      eastRoad:path.includes(tile([194,89])),
      finalRiver:path.includes(tile([189,94])),
    };
  }),
}));
const benchmark = results.find(m=>m.id==='shared');
if (benchmark.ceMatches!==20 || benchmark.habiMatches!==5) throw Error('Shared search baseline changed');
const pairedCases = [...unitComparison.observations,...(unitComparison.targetObservations ?? [])].map(row=>({
  id:row.id, formation:row.formation, landMobility:row.landMobility,
  start:tile(unitComparison.start), goal:tile(row.goal ?? unitComparison.goal),
  observed:row.tiles.map(tile), full:true, blocked:finder.blocks(wuyi.plan),
}));
const pairedUnits = models.map(model=>({
  model:model.id,
  cases:pairedCases.map(c=>compare(c,run(model,c.start,c.goal,c.blocked))),
}));
// Research hypothesis only: select the generic cost function by the supplied formation.
// This is not selected by city, goal, officer name or the path that best matches a photo.
const formationHypothesis = pairedCases.map(c=>{
  const model=models.find(m=>m.id===(c.formation==='방원'?'circleRatio':'shared'));
  return {...compare(c,run(model,c.start,c.goal,c.blocked)),formation:c.formation,model:model.id};
});
// Numeric experiment: no formation, officer, city or goal enters the cost function.
// The public table is normalized to the observed reference land mobility 21.
// Naval speed is unmeasured: scale 1 and scale 1.1 are alternative assumptions.
const mobilityCost = (landMobility,navalCostScale=1) => terrain =>
  Math.round(costs[terrain]*([14,24].includes(terrain)?navalCostScale:21/landMobility));
const mobilityOnly = pairedCases.map(c=>({
  ...compare(c,search(c.start,c.goal,c.blocked,mobilityCost(c.landMobility))),
  landMobility:c.landMobility,
}));
const navalSensitivity = [1,1.1].map(navalCostScale=>({
  landMobility:15,navalCostScale,
  cases:pairedCases.filter(c=>c.landMobility===15).map(c=>
    compare(c,search(c.start,c.goal,c.blocked,mobilityCost(c.landMobility,navalCostScale)))),
}));
const shouchun = cases[6];
const currentPath = finder.search(shouchun.start,shouchun.goal,shouchun.blocked).tiles;
const sum = (path,step) => path.slice(0,-1).reduce((value,t,i) =>
  value+step(data.tiles[t][0],data.tiles[path[i+1]][0]),0);
// These later observations are independent checks of the unchanged numeric model.
// The cropped first image has contextual identity, so report it separately.
const traitFreeCases = traitFreeComparison.observations.map(row=>({
  ...row, start:tile(traitFreeComparison.start), goal:tile(row.goal),
  observed:row.tiles.map(tile), full:true, blocked:finder.blocks(wuyi.plan),
}));
const traitFreeMobility = traitFreeCases.map(c=>{
  const step=mobilityCost(c.landMobility);
  const path=search(c.start,c.goal,c.blocked,step);
  const mismatch=c.observed.findIndex((t,i)=>path?.[i]!==t);
  return {
    ...compare(c,path), officer:c.officer, formation:c.formation,
    landMobility:c.landMobility, target:c.target, identityEvidence:c.identityEvidence,
    observedMoves:c.moves, observedCost:sum(c.observed,step), predictedCost:sum(path,step),
    observedTiles:c.observed.map(xy), predictedTiles:path.map(xy),
    firstDifference:mismatch<0?null:{
      previous:mismatch>0?xy(c.observed[mismatch-1]):null,
      observed:xy(c.observed[mismatch]), predicted:xy(path[mismatch]),
    },
  };
});
const traitFreeSummary = ['screen','context'].map(identityEvidence=>{
  const rows=traitFreeMobility.filter(c=>c.identityEvidence===identityEvidence);
  return {identityEvidence,total:rows.length,matches:rows.filter(c=>c.match).length};
});
// Diagnostic only. A matching move count is not an exact route match.
const traitFreeRounding = [
  ['round',Math.round],['floor',Math.floor],['ceil',Math.ceil],['fractional',v=>v],
].map(([id,round])=>({
  id, cases:traitFreeCases.map(c=>{
    const step=a=>round(costs[a]*([14,24].includes(a)?1:21/c.landMobility));
    return {...compare(c,search(c.start,c.goal,c.blocked,step)),identityEvidence:c.identityEvidence};
  }),
}));
const shouchunCosts = [currentPath,shouchun.observed].map((path,i)=>({
  path:i===0?'current':'observed', moves:path.length-1,
  staticCost:sum(path,models[0].step), transitionCost:sum(path,transition),
  forestTiles:path.filter(t=>data.tiles[t][0]===5).map(xy),
}));
export {data, finder, cases, pairedCases, traitFreeCases, search, compare, costs, transition, tile, xy, sum, Queue};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(JSON.stringify({
  note:'이 결과는 각 시험 모델을 모든 기록에 일괄 적용한 비교다. 실제 사진의 장수·진형 귀속은 일부 미확정이다.',
  models:results, targets, shouchunCosts, pairedUnits, formationHypothesis, mobilityOnly, navalSensitivity,
  traitFreeSummary, traitFreeMobility, traitFreeRounding,
},null,2));

