import {openWorld} from './world.mjs?v=7';
import {Pathfinder} from './search.mjs?v=11';

let finder;
self.onmessage=({data})=>{
  try {
    if(data.world){
      finder=new Pathfinder(openWorld(data.world));
      return;
    }
    const results=data.routes.map(([from,to],i)=>finder.route(from,to,data.plan,data.removedWalls,data.units?.[i]));
    postMessage({revision:data.revision,results});
  } catch(error){postMessage({revision:data.revision,error:error.message});}
};
