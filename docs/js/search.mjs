import {W,size} from './data.mjs?v=7';
import {cityAt,passable} from './world.mjs?v=7';
import {createProfile,edgeCost,heuristicFactor} from './mobility.mjs?v=11';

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
  constructor(board){
    this.data=board.data;
    this.edges=Array.from({length:size},(_,t)=>passable(this.data,t)?neighbors(t).filter(n=>passable(this.data,n)):[]);
    this.fixed=new Set();
    this.data.tiles.forEach((tile,i)=>{if(tile[3]>2)this.fixed.add(i);});
  }
  blocks(plan,removedWalls=[]) {
    const cells=new Set(this.fixed);
    for(const tile of removedWalls)cells.delete(tile);
    for(const [tile,kind] of plan){
      const category=this.data.facilities[kind].category;
      if(category===2 || category===3)cells.add(tile);
    }
    return cells;
  }
  search(src,dst,blocked,profile=createProfile()) {
    if(!passable(this.data,src)||!passable(this.data,dst)||blocked.has(src)||blocked.has(dst))return null;
    const sourceCity=cityAt(this.data,src);
    const best=new Int32Array(size),next=new Int32Array(size);
    const destinationCity=cityAt(this.data,dst);
    const factor=heuristicFactor(profile);
    const costs=Object.fromEntries(Object.entries(profile.terrain).map(([id,input])=>[id,edgeCost(input)]));
    best.fill(0x7fffffff);best[dst]=0;
    const queue=new MinQueue();queue.add(dst,0,0);
    while(queue.items.length){
      const item=queue.take(), t=item.tile;
      if(item.cost!==best[t])continue;
      if(t===src){
        const tiles=[t];while(tiles.at(-1)!==dst)tiles.push(next[tiles.at(-1)]);
        return {tiles,cost:item.cost};
      }
      for(const n of this.edges[t]){
        if(blocked.has(n))continue;
        const city=cityAt(this.data,n);
        if(city!==null && city!==sourceCity && city!==destinationCity)continue;
        const step=costs[this.data.tiles[n][0]];
        if(step===undefined)throw new Error('지형 이동 조건이 없습니다.');
        const candidate=item.cost+step;
        if(candidate>=best[n])continue;
        best[n]=candidate;next[n]=t;
        const estimate=Math.trunc(Math.fround(Math.fround(distance(n,src))*factor));
        queue.add(n,candidate,candidate+estimate);
      }
    }
    return null;
  }
  route(src,dst,plan,removedWalls=[],unit) {
    return this.search(src,dst,this.blocks(plan,removedWalls),createProfile(unit));
  }
}
