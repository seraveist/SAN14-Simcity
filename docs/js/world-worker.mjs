import {openWorld} from './world.mjs?v=12';
import {Pathfinder} from './search.mjs?v=11';
import {compareRoutes,sameBlocks} from './compare.mjs?v=12';
import {createProfile} from './mobility.mjs?v=11';

let finder,previousBlocks,previousRoutes=new Map();
self.onmessage=({data})=>{
  try {
    if(data.world){
      finder=new Pathfinder(openWorld(data.world));
      return;
    }
    const now=finder.blocks(data.plan,data.removedWalls);
    const base=finder.blocks(data.baseline.plan,data.baseline.removedWalls);
    if(!previousBlocks||!sameBlocks(base,previousBlocks))previousRoutes.clear();
    const same=sameBlocks(now,base),cache=new Map();
    const results=data.routes.map(([from,to],i)=>{
      const unit=data.units[i],profile=createProfile(unit),key=JSON.stringify([from,to,unit]);
      const result=finder.search(from,to,now,profile);
      const baseline=same?result:previousRoutes.has(key)?previousRoutes.get(key):finder.search(from,to,base,profile);
      cache.set(key,baseline);
      const change=compareRoutes(baseline,result);
      const blocked=now.has(from)?'출발지에 시설':now.has(to)?'목표에 시설':'통로 차단';
      return {result,baseline,change,blocked:result?null:blocked};
    });
    previousBlocks=base;previousRoutes=cache;
    postMessage({revision:data.revision,results});
  } catch(error){postMessage({revision:data.revision,error:error.message});}
};
