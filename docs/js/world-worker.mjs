import {openWorld} from './world.mjs?v=6';
import {Pathfinder} from './search.mjs?v=6';

let finder;
self.onmessage=({data})=>{
  try {
    if(data.world){
      finder=new Pathfinder(openWorld(data.world),data.movement);
      return;
    }
    const results=data.routes.map(([from,to])=>finder.route(from,to,data.plan,data.removedWalls));
    postMessage({revision:data.revision,results});
  } catch(error){postMessage({revision:data.revision,error:error.message});}
};
