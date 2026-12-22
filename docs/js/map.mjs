import {W,tileXY} from './data.mjs?v=14';

const pitch=Math.sqrt(3)/2,dirs=Array.from({length:6},(_,i)=>[Math.cos(i*Math.PI/3),Math.sin(i*Math.PI/3)]);
export const land=['#d5d9c7','#e1dfbf','#cfb489','#e3cba0','#b9c9a9','#a6b998','#99ae91','#b0bea0','#c1c39b','#9ca989','#9b9e89','#bba082','#abc9c4','#92b9bc','#a1c4c5','#bbae93','#ad9e86','#aba38d','#99b5a5','#9da28e','#a5a28f','#91b4b9','#c7c9b8','#c7c9b8','#82adb3'];
const water=new Set([12,13,14,21,24]);
const restrictionInk={partial:'#825018',cap:'#9b382a',other:'#595b4d'};
// Coordinates use a flat-topped hex with radius 10. The four strokes end inside its edges.
const hatch='M-9 .4 -1.2 -7.4 M-7 4.4 5 -7.6 M-5 7.6 7 -4.4 M1.2 7.4 9 -.4';
const wave='M-5 1 Q-3 -1 -1 .4 T4 .4';
const tree='M-3 2 -1 -3 1 2 Z M-1 2 V4';
const peak='M-5 2 -1 -2.5 3 2';
const terrainPaths={
  4:'M-5 2.5 Q-3 1.5 -1 2.5 T4 2.5 M-1 1.5 Q-1 -1 -3 -2 M0 1.5 0 -3.5 M1 1.5 Q2 -1 3 -1.5',
  5:tree,6:tree+' M0 1 2.5 -4 5 1 Z M2.5 1 V3',
  7:'M-4 2 Q-2 0 0 2 T4 2 M-3 -.5 -4 -3 M-2 -.5 -1 -3.5 M2 -.5 3 -2',
  8:peak,9:peak+' M1 -.3 3 -2 5 1',
  10:'M-6 3 -3 -1 .2 2 M-2 1 1.5 -4.5 6 3 M.1 -2.2 1 -1.5 2.3 -2.2',
  11:'M-6 1 -3 -3 -.8 -.4 M1 -.8 3 -3.5 5.5 .5 M-1.5 4 Q3 2 .6 1 Q-1 0 1 -1.8',
  12:wave,13:wave,14:wave+' M-3 3 Q-1 1.5 1 2.5 T5 2.5',
  21:wave,24:wave+' M-4 -1.5 Q-2 -3 0 -2 T4 -2'
};
// Paths use the 16-unit square around a hex centre. Keys are CE facility IDs.
const symbolPaths={
  3:'M-7 5 0 -6 7 5 Z M-2 5 0 0 2 5', // 진
  4:'M-6 6 V-5 H-3 V-2 H-1 V-5 H2 V-2 H4 V-5 H6 V6 Z M-1 6 V2 H2 V6', // 요새
  5:'M-6 -3 0 -7 6 -3 Z M-4 -2 V1 H4 V-2 M-3 1 -5 7 M3 1 5 7 M-4 5 H4', // 망루
  6:'M-6 4 H6 M-3 4 0 -2 3 4 M-5 0 5 -5 6 -7 M-4 6 H-3 M3 6 H4', // 투석대
  7:'M-5 -3 Q0 -6 5 -3 V3 Q0 6 -5 3 Z M-5 -3 Q0 0 5 -3 M-4 -7 2 -5', // 군악대
  8:'M-6 5 -5 -2 -3 -2 -2 5 Z M0 1 1 -6 3 -6 4 1 Z M3 6 4 3 6 3 7 6 Z', // 석병팔진
  9:'M-7 5 -4 -3 H4 L7 5 Z M-5 2 H5', // 토성
  10:'M-7 -4 H7 V5 H-7 Z M-7 0 H7 M-2 -4 V0 M3 0 V5', // 석벽
  11:'M0 6 Q-7 4 -4 -2 L-2 0 Q0 -3 1 -7 Q7 -1 4 4 Z', // 불함정
  12:'M-2 6 Q-8 3 -5 -4 L-3 -1 0 -7 1 -1 5 -5 Q7 4 2 6 Z', // 맹화함정
  13:'M-7 2 H7 L4 6 H-4 Z M-2 0 Q-4 -2 0 -7 Q4 -2 2 0', // 화선
  14:'M-7 -3 -3 4 H3 L7 -3 M-5 -3 -3 0 -1 -3 1 0 3 -3', // 구덩이
  15:'M-5 6 -3 -1 H3 L5 6 Z M-4 -2 H4 M-2 -4 0 -7 2 -4', // 망대
  16:'M-1 -2 2 -5 Q6 -8 7 -3 L4 0 Q2 2 0 1 M1 2 -2 5 Q-6 8 -7 3 L-4 0 Q-2 -2 0 -1 M-2 2 2 -2', // 철쇄
  17:'M-6 0 -4 -6 1 -5 2 -1 -2 2 Z M2 5 3 1 6 2 7 5 Z M-6 5 -4 3' // 낙석
};
const paths=new Map();
function cachedPath(source){
  if(!paths.has(source))paths.set(source,new Path2D(source));
  return paths.get(source);
}
function drawTerrainTexture(g,x,y,r,terrain,hatched,showIcon){
  const icon=showIcon&&terrainPaths[terrain];
  if(!hatched&&!icon)return;
  g.save();g.translate(x,y);g.scale(r/10,r/10);
  if(hatched){
    g.lineWidth=.68;g.strokeStyle='#3f504334';g.stroke(cachedPath(hatch));
  }
  if(icon){
    g.lineWidth=.82;g.lineCap='round';g.lineJoin='round';
    g.strokeStyle=water.has(terrain)?'#376f768f':'#44584291';g.stroke(cachedPath(icon));
  }
  g.restore();
}
function drawFacility(g,x,y,kind,ink,s){
  const symbol=cachedPath(symbolPaths[kind]);
  g.save();g.translate(x,y);
  const scale=Math.min(1.4,s/23);
  g.scale(scale,scale);g.lineJoin='round';g.lineCap='round';
  g.strokeStyle='#fff9de';g.lineWidth=3.8;g.stroke(symbol);
  g.strokeStyle=ink;g.lineWidth=1.8;g.stroke(symbol);
  g.restore();
}

function addRegionEdges(path,tiles,x,y,px,py,r,area){
  const up=y-(x&1),down=up+1;
  const adjacent=[[x+1,down],[x,y+1],[x-1,down],[x-1,up],[x,y-1],[x+1,up]];
  adjacent.forEach(([nx,ny],edge)=>{
    if(nx>=0&&nx<W&&ny>=0&&ny<W&&tiles[ny*W+nx][1]===area)return;
    const [ax,ay]=dirs[edge],[bx,by]=dirs[(edge+1)%6];
    path.moveTo(px+ax*r,py+ay*r);path.lineTo(px+bx*r,py+by*r);
  });
}

function routeBadge(g,[x,y],text,color,below,filled){
  const w=g.canvas.clientWidth,h=g.canvas.clientHeight;
  if(x<0||x>w||y<0||y>h)return;
  g.save();
  g.font='600 10px "Malgun Gothic",sans-serif';
  const width=Math.ceil(g.measureText(text).width)+10;
  const left=Math.max(2,Math.min(w-width-2,x-width/2));
  const top=Math.max(2,Math.min(h-19,below?y+11:y-28));
  g.beginPath();g.moveTo(x,y);g.lineTo(left+width/2,top+8);g.strokeStyle=color;g.lineWidth=1.2;g.stroke();
  g.beginPath();g.roundRect(left,top,width,17,4);g.fillStyle=filled?color:'#fffbed';g.fill();
  g.strokeStyle=filled?'#fffbed':color;g.stroke();
  g.fillStyle=filled?'white':color;g.textAlign='center';g.textBaseline='middle';g.fillText(text,left+width/2,top+8.5);
  g.restore();
}

export function drawRestriction(g,x,y,reason,radius){
  if(reason==='terrain'){
    const r=radius*1.48;
    g.beginPath();dirs.forEach(([dx,dy],i)=>i?g.lineTo(x+dx*r,y+dy*r):g.moveTo(x+dx*r,y+dy*r));
    g.closePath();g.fillStyle=land[4];g.fill();
    drawTerrainTexture(g,x,y,r,4,true,false);return;
  }
  const ink=restrictionInk[reason];
  g.beginPath();
  if(reason==='partial'){
    g.fillStyle=ink;
    g.arc(x,y,radius*.70,0,Math.PI*2);g.fill();
    return;
  }
  g.strokeStyle=ink;g.lineWidth=Math.max(1,radius*.55);g.lineCap='round';
  if(reason==='cap'){
    // Keep the thin quota indicator legible at odd and even viewport heights.
    const row=Math.floor(y)+.5;
    g.moveTo(x-radius*1.2,row);g.lineTo(x+radius*1.2,row);
  }
  else{
    g.moveTo(x-radius,y+radius);g.lineTo(x+radius,y-radius);
    g.moveTo(x-radius,y-radius);g.lineTo(x+radius,y+radius);
  }
  g.stroke();
}

export class Atlas {
  constructor(canvas,state,onPick,onHover,onCursor=onPick,onDraw=()=>{},onPanStart=()=>{}) {
    this.c=canvas;this.ctx=canvas.getContext('2d');this.state=state;this.onPick=onPick;this.onHover=onHover;
    this.s=17;this.cx=195;this.cy=111;this.frame=0;this.onDraw=onDraw;
    new ResizeObserver(()=>this.render()).observe(canvas);
    canvas.addEventListener('wheel',e=>{e.preventDefault();this.zoom(e.deltaY<0?1.16:1/1.16,e.offsetX,e.offsetY);},{passive:false});
    const pointers=new Map();
    let moved=false;
    const startMove=()=>{if(!moved)onPanStart();moved=true;};
    canvas.addEventListener('pointerdown',e=>{
      if(e.button!==0||pointers.size>=2)return;
      canvas.setPointerCapture(e.pointerId);
      if(pointers.size===0)moved=false;
      else startMove();
      pointers.set(e.pointerId,{x:e.offsetX,y:e.offsetY});
    });
    canvas.addEventListener('pointermove',e=>{
      const previous=pointers.get(e.pointerId);
      if(!previous){
        if(!pointers.size&&e.pointerType!=='touch')this.onHover(this.pickAt(e.offsetX,e.offsetY));
        return;
      }
      const x=e.offsetX,y=e.offsetY,dx=x-previous.x,dy=y-previous.y;
      if(!moved&&Math.hypot(dx,dy)<=4)return;
      startMove();
      let fraction=1;
      if(pointers.size===2){
        const other=[...pointers.values()].find(p=>p!==previous);
        const before=Math.hypot(previous.x-other.x,previous.y-other.y);
        const after=Math.hypot(x-other.x,y-other.y);
        if(before>0&&after>0)this.zoom(after/before,(previous.x+other.x)/2,(previous.y+other.y)/2);
        fraction=.5; // Pan by the displacement of the two-finger midpoint.
      }
      this.cx-=fraction*dx/(this.s*pitch);this.cy-=fraction*dy/this.s;
      previous.x=x;previous.y=y;
      this.clamp();this.render();
    });
    canvas.addEventListener('pointerup',e=>{
      if(pointers.delete(e.pointerId)&&!moved)this.onPick(this.pickAt(e.offsetX,e.offsetY));
    });
    const cancel=e=>{if(pointers.delete(e.pointerId))moved=true;};
    canvas.addEventListener('pointercancel',cancel);
    canvas.addEventListener('lostpointercapture',cancel);
    canvas.addEventListener('pointerleave',()=>this.onHover(null));
    canvas.addEventListener('keydown',e=>{
      if(e.key==='Enter'){e.preventDefault();if(this.state().selected!=null)this.onPick(this.state().selected);return;}
      if(e.key==='+'||e.key==='='||e.key==='-'){e.preventDefault();this.zoom(e.key==='-'?.82:1.22);return;}
      const dir={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
      if(!dir)return;e.preventDefault();
      const t=this.state().selected??this.at(canvas.clientWidth/2,canvas.clientHeight/2);
      if(t==null)return;const [x,y]=tileXY(t);
      const dest=Math.max(0,Math.min(219,y+dir[1]))*W+Math.max(0,Math.min(219,x+dir[0]));
      onCursor(dest);const [px,py]=this.pixel(dest);if(px<20||py<20||px>canvas.clientWidth-20||py>canvas.clientHeight-20)this.go(dest,false);
    });
  }
  clamp(){this.cx=Math.max(0,Math.min(W-1,this.cx));this.cy=Math.max(0,Math.min(W-1,this.cy));}
  get overview(){return this.state().board.data.publicWorld&&this.s<8;}
  pickAt(px,py){
    const tile=this.at(px,py);
    if(!this.overview)return tile;
    if(tile!=null&&this.state().board.kind[tile]>2)return tile;
    // At nationwide zoom the visible marker can extend beyond its hex.
    let best=null,nearest=Infinity;
    for(const [t,x,y,r] of this.markers??[]){
      const dx=Math.abs(px-x),dy=Math.abs(py-y),distance=dx*dx+dy*dy;
      if(dx+dy<=r && distance<nearest){best=t;nearest=distance;}
    }
    if(best!=null)return best;
    const label=this.hitLabels?.find(([x,y,w,h])=>px>=x&&px<=x+w&&py>=y&&py<=y+h);
    return label?label[4]:tile;
  }
  pixel(t){const [x,y]=tileXY(t);return [this.c.clientWidth/2+(x-this.cx)*pitch*this.s,this.c.clientHeight/2+(y-.5*(x%2)-this.cy)*this.s];}
  at(px,py){
    const x=this.cx+(px-this.c.clientWidth/2)/(pitch*this.s),y=this.cy+(py-this.c.clientHeight/2)/this.s;
    let closest=null,min=1/3+.001;
    for(let i=Math.round(x)-1;i<=Math.round(x)+1;i++){
      const j=Math.round(y+.5*(i%2)),d=((x-i)*pitch)**2+(y-j+.5*(i%2))**2;
      if(i>=0&&j>=0&&i<W&&j<W&&d<min){min=d;closest=j*W+i;}
    }return closest;
  }
  go(t,enlarge=true){const [x,y]=tileXY(t);this.cx=x;this.cy=y-(x%2)*.5;if(enlarge)this.s=Math.max(22,this.s);this.render();}
  fit(tiles,route=false){
    if(!tiles?.length)return;const xs=[],ys=[];
    for(const t of tiles){const [x,y]=tileXY(t);xs.push(x);ys.push(y-.5*(x%2));}
    const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
    this.cx=(left+right)/2;this.cy=(top+bottom)/2;
    const w=this.c.clientWidth,h=this.c.clientHeight;
    this.s=Math.max(.5,Math.min(31,w/((right-left+10)*pitch),h/(bottom-top+7),
      route?(w-84)/Math.max(1,(right-left)*pitch):Infinity,route?(h-100)/Math.max(1,bottom-top):Infinity));
    const [x0,,x1]=this.state().board.data.bounds??[0,0,W-1,W-1];
    const half=this.c.clientWidth/(2*pitch*this.s);
    if(!this.state().board.data.publicWorld)this.cx=x1-x0>=2*half?Math.max(x0+half,Math.min(x1-half,this.cx)):(x0+x1)/2;
    this.render();
  }
  zoom(f,px=this.c.clientWidth/2,py=this.c.clientHeight/2){
    const prev=this.s;this.s=Math.max(this.state().board.data.publicWorld?1:7,Math.min(58,this.s*f));
    this.cx+=(px-this.c.clientWidth/2)/pitch*(1/prev-1/this.s);this.cy+=(py-this.c.clientHeight/2)*(1/prev-1/this.s);
    this.clamp();this.render();
  }
  render(){if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;this.draw();});}
  draw(){
    const {board,selected,lines,origin,active}=this.state();if(!board)return;
    const c=this.c,g=this.ctx,w=c.clientWidth,h=c.clientHeight,dpr=Math.min(2,devicePixelRatio||1),s=this.s;
    if(!w||!h)return;if(c.width!==Math.round(w*dpr)||c.height!==Math.round(h*dpr)){c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);}
    g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);g.fillStyle='#d6d9c9';g.fillRect(0,0,w,h);
    const hex=(px,py)=>{g.beginPath();dirs.forEach(([x,y],i)=>i?g.lineTo(px+x*s/Math.sqrt(3),py+y*s/Math.sqrt(3)):g.moveTo(px+x*s/Math.sqrt(3),py+y*s/Math.sqrt(3)));g.closePath();};
    const labels=[],objects=[],r=s/Math.sqrt(3);
    const x0=Math.max(0,Math.floor(this.cx-w/(2*pitch*s))-1),x1=Math.min(219,Math.ceil(this.cx+w/(2*pitch*s))+1);
    const y0=Math.max(0,Math.floor(this.cy-h/(2*s))-1),y1=Math.min(219,Math.ceil(this.cy+h/(2*s))+1);
    const overview=this.overview;
    const selectedArea=selected==null?0:board.data.tiles[selected][1];
    const influence=selected==null?null:this.state().influence;
    const [sx,sy]=tileXY(influence?.tile??0),sz=sy-Math.ceil(sx/2);
    const border=new Path2D();
    if(overview){
      if(this.backData!==board.data){
        const img=document.createElement('canvas');img.width=Math.ceil(W*pitch*5)+5;img.height=W*5+5;
        const bg=img.getContext('2d');
        board.data.tiles.forEach((tile,t)=>{
          const x=t%W,y=Math.floor(t/W),px=2.5+x*pitch*5,py=2.5+(y-.5*(x%2))*5;
          bg.fillStyle=!tile[1]?'#c9d1c7':land[tile[0]]||'#c8cfbd';
          bg.beginPath();for(let i=0;i<6;i++){const [dx,dy]=dirs[i],xx=px+dx*3.12,yy=py+dy*3.12;if(i)bg.lineTo(xx,yy);else bg.moveTo(xx,yy);}bg.closePath();bg.fill();
        });
        this.backData=board.data;this.back=img;
      }
      const [ox,oy]=this.pixel(0);
      g.drawImage(this.back,ox-s/2,oy-s/2,this.back.width*s/5,this.back.height*s/5);
      for(const a of board.data.cities){const [px,py]=this.pixel(a.center);labels.push({t:a.center,px,py,name:a.name,city:true});}
      for(const t of board.data.referenceWalls||[])if(board.kind[t]>2)objects.push(t);
    }
    if(!overview)for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const t=y*W+x,rec=board.data.tiles[t],terrain=rec[0],area=board.data.areas[rec[1]];
      if(!terrain)continue;
      const [px,py]=this.pixel(t),noise=((x*71+y*19+x*y*3)%17)/17;
      g.fillStyle=board.data.publicWorld&&!rec[1]?'#c9d1c7':(land[terrain]||'#c8cfbd');
      hex(px,py);g.fill();g.lineWidth=.55;g.strokeStyle='#62755735';g.stroke();
      if(influence){
        const dx=x-sx,dz=y-Math.ceil(x/2)-sz;
        if(t===influence.tile){g.strokeStyle='#923b20';g.lineWidth=1.8;g.stroke();}
        else if(Math.max(Math.abs(dx),Math.abs(dz),Math.abs(dx+dz))<=influence.radius){
          g.fillStyle='#b752231c';g.fill();
        }
      }
      {
        const {allowed,restriction}=board.constructionAt(t);
        const hatched=restriction==='terrain';
        if(!allowed.length&&!board.kind[t]){
          drawTerrainTexture(g,px,py,r,terrain,hatched,s>=20||noise>.38);
        }
        // An occupied hex already has a centre symbol. Replaceable traps can still show a quota or partial mark.
        if(restriction&&!hatched&&!(restriction==='other'&&board.kind[t])){
          drawRestriction(g,px+r*.30,py-s*.23,restriction,Math.max(1.5,Math.min(3.8,s*.115)));
        }
      }
      if(selectedArea&&rec[1]===selectedArea)addRegionEdges(border,board.data.tiles,x,y,px,py,r,selectedArea);
      if(area?.valid&&area.center===t)labels.push({t,px,py,name:area.name,city:terrain===16});
      if(rec[3]>2 && board.kind[t]>2)objects.push(t);
    }
    if(selectedArea&&!overview){
      g.strokeStyle='#3c6b63';g.lineWidth=1.45;g.stroke(border);
    }
    const path=(tiles,col,width)=>{
      if(!tiles?.length)return;g.beginPath();tiles.forEach((t,i)=>{const p=this.pixel(t);if(i)g.lineTo(...p);else g.moveTo(...p);});
      g.strokeStyle=col;g.lineWidth=width;g.lineJoin='round';g.lineCap='round';g.stroke();
    };
    const current=lines.find(l=>l.slot===active);
    if(this.state().showBaseline && current?.baseline && ['changed','blocked'].includes(current.change?.status)){
      g.save();g.setLineDash([6,5]);
      path(current.baseline.tiles,'#fcf9ee',5);
      path(current.baseline.tiles,'#394859',2.5);
      g.restore();
    }
    for(const line of [...lines].sort((a,b)=>Number(a.slot===active)-Number(b.slot===active))){
      const focus=line.slot===active;
      if(!line.result)continue;
      path(line.result.tiles,'#fff6d9',focus?5:3.5);path(line.result.tiles,line.color,focus?3:1.8);
      const [px,py]=this.pixel(line.to);g.beginPath();g.arc(px,py,focus?5:3,0,2*Math.PI);
      g.fillStyle=line.color;g.fill();g.strokeStyle='white';g.lineWidth=1;g.stroke();
    }
    labels.sort((a,b)=>Number(a.city)-Number(b.city));
    this.hitLabels=[];
    if(overview)labels.sort((a,b)=>Number(['광릉','수춘','건업','성도','장안','낙양'].includes(b.name))-Number(['광릉','수춘','건업','성도','장안','낙양'].includes(a.name)));
    for(const {px,py,name,city,t} of labels){
      if(overview){
        if(px<0||py<0||px>w||py>h)continue;
        g.fillStyle='#324d42';g.beginPath();g.arc(px,py,2.6,0,Math.PI*2);g.fill();
        g.font='600 10px "Malgun Gothic",sans-serif';const width=g.measureText(name).width+5;
        const left=px-3,top=py-8;
        if(this.hitLabels.some(([x,y,ww,hh])=>left<x+ww+2&&left+width+7>x&&top<y+hh&&top+12>y))continue;
        g.strokeStyle='#f3f2df';g.lineWidth=3;g.strokeText(name,px+4,py+1);g.fillText(name,px+4,py+1);
        this.hitLabels.push([left,top,width+7,12,t]);continue;
      }
      if(!city&&s<10)continue;
      g.fillStyle='#5d705d';g.strokeStyle='#faf4db';g.lineWidth=1;
      if(city){g.beginPath();g.moveTo(px-7,py+4);for(const [dx,dy] of [[-7,-5],[-4,-5],[-4,-2],[-1,-2],[-1,-6],[2,-6],[2,-2],[5,-2],[5,-5],[8,-5],[8,4]])g.lineTo(px+dx,py+dy);g.closePath();g.fill();g.stroke();}
      else{g.fillRect(px-2.5,py-2.5,5,5);}
      g.font='600 11px "Malgun Gothic", sans-serif';g.textBaseline='middle';
      g.lineWidth=3;g.strokeStyle='#efefda';g.strokeText(name,px+6,py-5);g.fillStyle='#3f5546';g.fillText(name,px+6,py-5);
    }
    this.markers=[];
    const facilities=new Set([...objects,...board.plan.map(p=>p.tile)]);
    for(const t of facilities){
      const [x,y]=this.pixel(t);
      if(x< -6||y< -6||x>w+6||y>h+6)continue;
      const original=board.data.tiles[t][3]>2&&!board.removedWalls.has(t);
      const ink=board.kind[t]===16?'#472c86':original?'#74644f':'#964626';
      if(!overview){
        // Centre thin symbol strokes on a device pixel, including at even map widths.
        drawFacility(g,(Math.floor(x*dpr)+.5)/dpr,(Math.floor(y*dpr)+.5)/dpr,board.kind[t],ink,s);
        continue;
      }
      const half=original?3:4;
      g.save();g.translate(x,y);g.rotate(Math.PI/4);
      g.fillStyle=ink;
      g.fillRect(-half,-half,half*2,half*2);g.strokeStyle='#fff6d6';g.lineWidth=1.3;
      g.strokeRect(-half,-half,half*2,half*2);g.restore();
      this.markers.push([t,x,y,(half+.65)*Math.SQRT2]);
    }
    if(selected!=null){const [px,py]=this.pixel(selected);hex(px,py);g.strokeStyle='#884633';g.lineWidth=2.8;g.stroke();}
    if(origin!=null){const [px,py]=this.pixel(origin);g.beginPath();g.arc(px,py,Math.max(8,s*.7),0,2*Math.PI);g.strokeStyle='#a34c21';g.lineWidth=3;g.stroke();}
    const line=lines.find(l=>l.slot===active);
    if(line&&!line.pending&&!line.error){
      const start=this.pixel(line.from),end=this.pixel(line.to);
      routeBadge(g,start,(line.slot+1)+' 출발',line.color,start[1]>end[1],false);
      routeBadge(g,end,(line.slot+1)+(line.result?' 도착':' 차단'),line.result?line.color:'#913a27',start[1]<=end[1],true);
      const tiles=line.result?.tiles??[],mid=Math.floor(tiles.length/2);
      if(!overview&&mid>0){
        const [x,y]=this.pixel(tiles[mid]),[prevX,prevY]=this.pixel(tiles[mid-1]);
        g.save();g.translate((x+prevX)/2,(y+prevY)/2);g.rotate(Math.atan2(y-prevY,x-prevX));
        g.beginPath();g.moveTo(4,0);g.lineTo(-3,-3.5);g.lineTo(-3,3.5);g.closePath();
        g.fillStyle=line.color;g.fill();g.strokeStyle='#fffbed';g.lineWidth=1;g.stroke();g.restore();
      }
    }
    this.onDraw();
  }
}
