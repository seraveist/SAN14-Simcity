// Bit positions correspond to the existing desktop planner's reason codes.
export const rules=['scenery','terrain','occupied','slots','owner','cap','trap','unlock','spacing'];
export class Board {
  constructor(data) {
    this.data=data;
    this.terrain=data.facilities.map(f=>new Set(f.terrain));
    this.kindsByTerrain=[];
    for(let kind=3;kind<=17;kind++){
      for(const id of this.terrain[kind]){
        (this.kindsByTerrain[id]??=[]).push(kind);
      }
    }
    this.baseUsage=new Int32Array(data.areas.length);
    for(const t of data.tiles){
      if([2,3,4].includes(data.facilities[t[3]].category))this.baseUsage[t[1]]++;
    }
    this.plan=[];
    this.removedWalls=new Set();
    this.history=[];
    this.rebuild();
  }
  rebuild() {
    this.constructionCache=[];
    const {tiles,builders}=this.data;
    this.usage=this.baseUsage.slice();
    this.kind=new Uint8Array(tiles.length);this.owner=new Uint8Array(tiles.length);
    for(let t=0;t<tiles.length;t++){
      this.kind[t]=tiles[t][3];this.owner[t]=tiles[t][4];
    }
    for(const tile of this.removedWalls){
      this.kind[tile]=0;
      this.owner[tile]=0;
      this.usage[tiles[tile][1]]--;
    }
    this.existingUsage=this.usage.slice();
    for (const {tile,kind,who} of this.plan) {
      if(!this.kind[tile]) this.usage[tiles[tile][1]]++;
      this.kind[tile]=kind; this.owner[tile]=builders[who].force;
    }
    this.free=2939-this.usage.reduce((s,i)=>s+i,0);
    this.spacing=new Uint8Array(tiles.length);
    for(let t=0;t<tiles.length;t++)if(this.kind[t])this.markSpacing(t);
  }
  markSpacing(t){
    const f=this.data.facilities[this.kind[t]],r=Math.min(4,f.radius);
    if(!r || ![1,2].includes(f.category))return;
    const x=t%220, z=Math.floor(t/220)-Math.ceil(x/2);
    for(let dx=-r;dx<=r;dx++){
      for(let dz=Math.max(-r,-dx-r);dz<=Math.min(r,-dx+r);dz++){
        if(!dx && !dz)continue;
        const nx=x+dx,ny=z+dz+Math.ceil(nx/2);
        if(nx>=0 && nx<220 && ny>=0 && ny<220)this.spacing[ny*220+nx] |= (f.category===1 ? 1 : 2);
      }
    }
  }
  mask(t,k,w=0) {
    const d=this.data,[terrain,area,owner,,,scenery]=d.tiles[t];
    const b=d.builders[w], f=d.facilities[k], a=d.areas[area], old=this.kind[t];
    let m=0;
    if(scenery)m|=1;
    if(!this.terrain[k].has(terrain))m|=2;
    if(old && (d.facilities[old].category!==4 || !b.relations[this.owner[t]]))m|=4;
    if(!old && !this.free)m|=8;
    if(b.force!==owner && !b.relations[owner])m|=16;
    if(a.valid && this.usage[area]>=a.cap)m|=32;
    if(!d.publicWorld && f.category===4 && a.valid && d.tiles[a.center][2]!==b.force)m|=64;
    if(!b.allowed[k])m|=128;
    if(this.spacing[t] & (f.category===2 ? 3 : 1))m|=256;
    return m;
  }
  constructionAt(tile) {
    if(this.constructionCache[tile])return this.constructionCache[tile];
    const candidates=this.kindsByTerrain[this.data.tiles[tile][0]]??[];
    const allowed=[];
    let capLimited=false;
    for(const kind of candidates){
      const mask=this.mask(tile,kind);
      if(mask===0)allowed.push(kind);
      else if(mask===32)capLimited=true; // Removing the quota alone would permit construction.
    }
    let restriction=null;
    if(!candidates.length)restriction='terrain';
    else if(!allowed.length)restriction=capLimited?'cap':'other';
    else if(allowed.length<candidates.length)restriction='partial';
    return this.constructionCache[tile]={allowed,restriction};
  }
  add(tile,kind,who=0) {
    if(this.mask(tile,kind,who))throw new Error('건설 불가');
    this.plan.push({tile,kind,who,force:this.data.builders[who].force});
    this.history.push({type:'add'});
    // Only traps may be replaced; they never contributed a spacing radius.
    // Removal and undo still rebuild to account for overlapping influence areas.
    if(!this.kind[tile]){
      this.usage[this.data.tiles[tile][1]]++;
      this.free--;
    }
    this.kind[tile]=kind;
    this.owner[tile]=this.data.builders[who].force;
    this.markSpacing(tile);
    this.constructionCache=[];
  }
  setReferenceWalls(enabled){
    const walls=this.data.referenceWalls;
    if(enabled){
      const usage=this.usage.slice();
      if(this.free<this.removedWalls.size)throw new Error('전체 시설 한도를 확인하세요.');
      for(const tile of this.removedWalls){
        const region=this.data.tiles[tile][1],area=this.data.areas[region];
        if(this.kind[tile])throw new Error(area.name+' ('+tile%220+', '+Math.floor(tile/220)+')에 이미 시설이 있습니다.');
        if(++usage[region]>area.cap)throw new Error(area.name+'의 지역 한도를 초과합니다.');
      }
    }
    this.history.push({type:'walls',previous:this.removedWalls});
    this.removedWalls=new Set(enabled?[]:walls);
    this.rebuild();
  }
  resetPlacements() {
    const walls=this.data.referenceWalls??[];
    if(!this.plan.length&&this.removedWalls.size===walls.length)return false;
    // Swap both collections so a single undo restores earlier trap replacements too.
    this.history.push({type:'reset',plan:this.plan,removedWalls:this.removedWalls});
    this.plan=[];
    this.removedWalls=new Set(walls);
    this.rebuild();
    return true;
  }
  remove(tile) {
    // A replaceable trap can have several placements on the same tile in a saved plan.
    const removed=[];
    this.plan.forEach((placement,index)=>{
      if(placement.tile===tile) removed.push({placement,index});
    });
    if(removed.length){
      this.plan=this.plan.filter(placement=>placement.tile!==tile);
      this.history.push({type:'remove',removed});
    }else if(this.kind[tile]===9 && this.data.referenceWalls?.includes(tile)){
      this.removedWalls.add(tile);
      this.history.push({type:'removeWall',tile});
    }else return false;
    this.rebuild();
    return true;
  }
  undo() {
    const action=this.history.pop();
    if(!action)return;
    if(action.type==='add')this.plan.pop();
    else if(action.type==='reset'){
      this.plan=action.plan;
      this.removedWalls=action.removedWalls;
    }
    else if(action.type==='walls')this.removedWalls=action.previous;
    else if(action.type==='removeWall')this.removedWalls.delete(action.tile);
    else for(const {placement,index} of action.removed)this.plan.splice(index,0,placement);
    this.rebuild();
  }
}
