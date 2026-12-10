import {W,size} from './data.mjs';
import {cityAt,passable} from './world.mjs';

// Search costs and twelfths of a day measured separately in CE's march preview.
const standard = {
  cost:[0,11,7,14,18,14,17,36,14,17,19,12,18,22,14,7,7,7,7,0,0,0,0,0,14],
  heuristic:7.37028265
};
const shouchun = {
  cost:[0,11,7,15,18,15,17,37,15,17,20,12,18,22,14,7,7,7,7,0,0,0,0,0,14],
  heuristic:7.51201916
};
export const profileFor = src => src===23037 ? shouchun : standard;

// CE searches back from the destination. Equal priorities leave the queue in insertion order.
class MinQueue {
  constructor(){this.items=[];this.sequence=0;}
  before(a,b){return a.score<b.score || (a.score===b.score && a.order<b.order);}
  add(tile,cost,score){
    const item={tile,cost,score,order:this.sequence++},heap=this.items;
    let i=heap.length;heap.push(item);
    while(i>0){const parent=(i-1)>>1;if(!this.before(item,heap[parent]))break;heap[i]=heap[parent];i=parent;}
    heap[i]=item;
  }
  take(){
    const heap=this.items,first=heap[0],last=heap.pop();
    if(heap.length){
      let i=0;
      while(2*i+1<heap.length){
        let child=2*i+1;
        if(child+1<heap.length&&this.before(heap[child+1],heap[child]))child++;
        if(!this.before(heap[child],last))break;
        heap[i]=heap[child];i=child;
      }
      heap[i]=last;
    }
    return first;
  }
}
export function neighbors(tile) {
  const x=tile%W,y=Math.floor(tile/W),up=y-(x&1),down=up+1;
  const points=[[x-1,up],[x,y-1],[x+1,up],[x-1,down],[x,y+1],[x+1,down]];
  return points.filter(([i,j])=>i>=0&&j>=0&&i<W&&j<W).map(([i,j])=>j*W+i);
}
const axialY = t => Math.floor(t/W)-Math.ceil((t%W)/2);
export function distance(a,b){
  const x=a%W-b%W, y=axialY(a)-axialY(b);
  return Math.max(Math.abs(x),Math.abs(y),Math.abs(x+y));
}
export class Pathfinder {
  constructor(board,catalog,movement){
    this.data=board.data;
    this.edges=Array.from({length:size},(_,t)=>passable(this.data,t)?neighbors(t).filter(n=>passable(this.data,n)):[]);
    this.cityForce=new Map(this.data.cities.map(c=>[c.center,this.data.builders.find(b=>b.city===c.name).force]));
    this.references=[...catalog.cases,...catalog.checks];
    this.fixed=new Set();
    this.data.tiles.forEach((tile,i)=>{if(tile[3]>2)this.fixed.add(i);});
    this.movement=movement;
    this.terrainIndex=new Map(movement.terrain.map((t,i)=>[t,i]));
  }
  blocks(plan,src,removedWalls=[]) {
    const cells=new Set(this.fixed), force=this.cityForce.get(src);
    for(const tile of removedWalls)cells.delete(tile);
    for(const [tile,kind,who] of plan){
      const category=this.data.facilities[kind].category;
      if((category===2 || category===3) && this.data.builders[who].force!==force) cells.add(tile);
    }
    return cells;
  }
  search(src,dst,blocked) {
    if(!passable(this.data,src)||!passable(this.data,dst)||blocked.has(dst))return null;
    const {cost,heuristic}=profileFor(src),best=new Int32Array(size),next=new Int32Array(size);
    const destinationCity=cityAt(this.data,dst);
    best.fill(0x7fffffff);best[dst]=0;
    const queue=new MinQueue();queue.add(dst,0,0);
    while(queue.items.length){
      const item=queue.take(), t=item.tile;
      if(item.cost!==best[t])continue;
      if(t===src){
        const tiles=[t];while(tiles.at(-1)!==dst)tiles.push(next[tiles.at(-1)]);
        const matrix=this.movement.transitions[src===23037?'shouchun':'standard'];
        let sum=0;
        for(let i=1;i<tiles.length-1;i++){
          const from=this.terrainIndex.get(this.data.tiles[tiles[i-1]][0]);
          const to=this.terrainIndex.get(this.data.tiles[tiles[i]][0]);
          sum+=matrix[from][to];
        }
        return {tiles,days:Math.floor(sum/this.movement.ticksPerDay)};
      }
      for(const n of this.edges[t]){
        if(blocked.has(n))continue;
        const city=cityAt(this.data,n);
        if(city!==null && city!==src && city!==destinationCity)continue;
        const candidate=item.cost+cost[this.data.tiles[n][0]];
        if(candidate>=best[n])continue;
        best[n]=candidate;next[n]=t;
        queue.add(n,candidate,candidate+Math.trunc(distance(n,src)*heuristic));
      }
    }
    return null;
  }
  route(src,dst,plan,removedWalls=[]) {
    const cases=this.references.filter(c=>c.tiles[0]===src&&c.tiles.at(-1)===dst);
    const blocked=this.blocks(plan,src,removedWalls);
    const calculated=this.search(src,dst,blocked);
    if(!calculated)return null;
    // Reference results are used only to certify an independently calculated result.
    for(const c of removedWalls.length?[]:cases){
      if(c.plan.length===plan.length && c.plan.every(([tile,kind,who])=>plan.some(([t,k,w])=>
           t===tile && k===kind && (who===w || (w===3 && this.data.builders[who].force!==this.cityForce.get(src))))) &&
         c.days===calculated.days && c.tiles.length===calculated.tiles.length &&
         c.tiles.every((t,i)=>calculated.tiles[i]===t))return {...calculated,quality:'reference'};
    }
    return {...calculated,quality:'model'};
  }
}
