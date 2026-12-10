import {openWorld} from './world.mjs';
import {Pathfinder} from './search.mjs';

let finder;
const bases=new Map();
self.onmessage=({data})=>{
  try {
    if(data.world){
      finder=new Pathfinder(openWorld(data.world),data.catalog,data.movement);
      return;
    }
    const results=data.routes.map(([from,to])=>{
      const key=from+'-'+to;
      if(!bases.has(key)){
        if(bases.size>=100)bases.delete(bases.keys().next().value);
        bases.set(key,finder.route(from,to,[]));
      }
      const base=bases.get(key);
      const removedWalls=data.removedWalls??[];
      return {base,result:data.plan.length||removedWalls.length?finder.route(from,to,data.plan,removedWalls):base};
    });
    postMessage({revision:data.revision,results});
  } catch(error){postMessage({revision:data.revision,error:error.message});}
};
