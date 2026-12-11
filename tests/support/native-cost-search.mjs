// Research-only CE search arithmetic. Profiles contain measured inputs, not fitted costs.
import {Queue} from '../route-conditions.mjs';
import {cityAt,passable} from '../../docs/js/world.mjs';
import {distance} from '../../docs/js/search.mjs';

export function edgeCost(input) {
  if(!input || !Number.isFinite(input.raw) || !Number.isFinite(input.speed) || input.raw<=0 || input.speed<=0)
    throw new Error('Missing or invalid native terrain input');
  return Math.trunc(Math.fround(Math.fround(input.raw)/Math.fround(input.speed)));
}

export function heuristicFactor(profile) {
  const road=Math.fround(profile.terrain[2].raw), speed=Math.fround(profile.baseSpeed);
  if(!Number.isFinite(speed)||speed<=0)throw new Error('Missing native base mobility');
  return Math.fround(road/Math.min(road,speed));
}

export function nativeSearch(finder,profile,start,goal,blocked) {
  const {data}=finder;
  if(!passable(data,start)||!passable(data,goal)||blocked.has(start)||blocked.has(goal))return null;
  const sourceCity=cityAt(data,start),targetCity=cityAt(data,goal);
  const factor=heuristicFactor(profile),best=new Float64Array(data.tiles.length),next=new Int32Array(data.tiles.length);
  best.fill(Infinity);best[goal]=0;
  const queue=new Queue();queue.add(goal,0,0);
  while(queue.items.length){
    const current=queue.take();
    if(current.cost!==best[current.tile])continue;
    if(current.tile===start){
      const tiles=[start];
      while(tiles.at(-1)!==goal)tiles.push(next[tiles.at(-1)]);
      return {tiles,cost:current.cost};
    }
    for(const other of finder.edges[current.tile]){
      if(blocked.has(other))continue;
      const city=cityAt(data,other);
      if(city!==null&&city!==sourceCity&&city!==targetCity)continue;
      const cost=current.cost+edgeCost(profile.terrain[data.tiles[other][0]]);
      if(cost>=best[other])continue;
      best[other]=cost;next[other]=current.tile;
      const estimate=Math.trunc(Math.fround(Math.fround(distance(other,start))*factor));
      queue.add(other,cost,cost+estimate);
    }
  }
  return null;
}
