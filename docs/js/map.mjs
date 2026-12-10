import {W,tileXY} from './data.mjs';

const pitch=Math.sqrt(3)/2,dirs=Array.from({length:6},(_,i)=>[Math.cos(i*Math.PI/3),Math.sin(i*Math.PI/3)]);
const land=['#d5d9c7','#e1dfbf','#cfb489','#e3cba0','#b9c9a9','#a6b998','#99ae91','#b0bea0','#b5b89b','#a8ae93','#9b9e89','#bba082','#abc9c4','#92b9bc','#a1c4c5','#bbae93','#ad9e86','#aba38d','#99b5a5','#9da28e','#a5a28f','#91b4b9','#c7c9b8','#c7c9b8','#82adb3'];
const water=new Set([12,13,14,21,24]),hills=new Set([8,9,10,11,19,20]);

export class Atlas {
  constructor(canvas,state,onPick,onHover,onCursor=onPick,onDraw=()=>{}) {
    this.c=canvas;this.ctx=canvas.getContext('2d');this.state=state;this.onPick=onPick;this.onHover=onHover;
    this.s=17;this.cx=195;this.cy=111;this.drag=null;this.frame=0;this.onDraw=onDraw;
    new ResizeObserver(()=>this.render()).observe(canvas);
    canvas.addEventListener('wheel',e=>{e.preventDefault();this.zoom(e.deltaY<0?1.16:1/1.16,e.offsetX,e.offsetY);},{passive:false});
    canvas.addEventListener('pointerdown',e=>{
      canvas.setPointerCapture(e.pointerId);this.drag={x:e.clientX,y:e.clientY,cx:this.cx,cy:this.cy,moved:false};
    });
    canvas.addEventListener('pointermove',e=>{
      const d=this.drag;
      if(d && (d.moved||Math.hypot(e.clientX-d.x,e.clientY-d.y)>4)){
        d.moved=true;this.cx=d.cx-(e.clientX-d.x)/(this.s*pitch);this.cy=d.cy-(e.clientY-d.y)/this.s;this.clamp();this.render();
      }else this.onHover(this.pickAt(e.offsetX,e.offsetY));
    });
    canvas.addEventListener('pointerup',e=>{
      if(this.drag&&!this.drag.moved){
        this.onPick(this.pickAt(e.offsetX,e.offsetY));
      }
      this.drag=null;
    });
    canvas.addEventListener('pointercancel',()=>this.drag=null);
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
  pickAt(px,py){
    const tile=this.at(px,py);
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
  fit(tiles){
    if(!tiles?.length)return;const xs=[],ys=[];
    for(const t of tiles){const [x,y]=tileXY(t);xs.push(x);ys.push(y-.5*(x%2));}
    const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
    this.cx=(left+right)/2;this.cy=(top+bottom)/2;
    this.s=Math.max(1,Math.min(31,this.c.clientWidth/((right-left+10)*pitch),this.c.clientHeight/(bottom-top+7)));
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
    const {board,base,result,selected,overlay,kind,who,lines,origin,active}=this.state();if(!board)return;
    const c=this.c,g=this.ctx,w=c.clientWidth,h=c.clientHeight,dpr=Math.min(2,devicePixelRatio||1),s=this.s;
    if(!w||!h)return;if(c.width!==Math.round(w*dpr)||c.height!==Math.round(h*dpr)){c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);}
    g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);g.fillStyle='#d6d9c9';g.fillRect(0,0,w,h);
    const hex=(px,py)=>{g.beginPath();dirs.forEach(([x,y],i)=>i?g.lineTo(px+x*s/Math.sqrt(3),py+y*s/Math.sqrt(3)):g.moveTo(px+x*s/Math.sqrt(3),py+y*s/Math.sqrt(3)));g.closePath();};
    const labels=[],objects=[],r=s/Math.sqrt(3);
    const x0=Math.max(0,Math.floor(this.cx-w/(2*pitch*s))-1),x1=Math.min(219,Math.ceil(this.cx+w/(2*pitch*s))+1);
    const y0=Math.max(0,Math.floor(this.cy-h/(2*s))-1),y1=Math.min(219,Math.ceil(this.cy+h/(2*s))+1);
    const overview=board.data.publicWorld&&s<8;
    if(overview){
      const key=[overlay,overlay?kind:0,overlay?who:0,overlay?board.revision:0].join('/');
      if(this.backKey!==key||this.backBoard!==board){
        const img=document.createElement('canvas');img.width=Math.ceil(W*pitch*5)+5;img.height=W*5+5;
        const bg=img.getContext('2d');
        board.data.tiles.forEach((tile,t)=>{
          const x=t%W,y=Math.floor(t/W),px=2.5+x*pitch*5,py=2.5+(y-.5*(x%2))*5;
          const m=overlay&&tile[1]?board.mask(t,kind,who):0;
          bg.fillStyle=!tile[1]?'#c9d1c7':m&32?'#ca9f92':m&256?'#d6b998':m?'#c8cdc1':land[tile[0]]||'#c8cfbd';
          bg.beginPath();for(let i=0;i<6;i++){const [dx,dy]=dirs[i],xx=px+dx*3.12,yy=py+dy*3.12;if(i)bg.lineTo(xx,yy);else bg.moveTo(xx,yy);}bg.closePath();bg.fill();
        });
        this.backKey=key;this.backBoard=board;this.back=img;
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
      const mask=overlay?board.mask(t,kind,who):0;
      g.fillStyle=board.data.publicWorld&&!rec[1]?'#c9d1c7':mask&32?'#ca9f92':mask&256?'#d6b998':mask?'#c8cdc1':(land[terrain]||'#c8cfbd');
      hex(px,py);g.fill();g.lineWidth=.55;g.strokeStyle='#62755735';g.stroke();
      if(overlay&&mask&&s>=12){g.strokeStyle=mask&32?'#aa6859':mask&256?'#a37550':'#8f9a89';g.lineWidth=1;
        g.beginPath();if(mask&256||mask&32){g.moveTo(px-2,py+2);g.lineTo(px+2,py-2);if(mask&32){g.moveTo(px-2,py-2);g.lineTo(px+2,py+2);}}else{g.moveTo(px-.6,py);g.lineTo(px+.6,py);}g.stroke();
      }else if(s>=10&&noise>.38){
        g.strokeStyle=water.has(terrain)?'#63949466':'#65785166';g.lineWidth=.75;g.beginPath();
        if(water.has(terrain)){g.moveTo(px-r*.45,py+1);g.quadraticCurveTo(px-r*.16,py-1,px,py+.6);g.quadraticCurveTo(px+r*.22,py+1.6,px+r*.46,py-.2);}
        else if(hills.has(terrain)){g.moveTo(px-r*.48,py+2);g.lineTo(px-r*.13,py-r*.35);g.lineTo(px+r*.14,py+1);g.lineTo(px+r*.29,py-r*.12);g.lineTo(px+r*.50,py+2);}
        else if(terrain===5||terrain===6){for(const off of [-.24,.2]){const xx=px+r*off;g.moveTo(xx-2,py+1);g.lineTo(xx,py-3);g.lineTo(xx+2,py+1);g.moveTo(xx,py-2);g.lineTo(xx,py+3);}}
        else if(terrain===4){g.moveTo(px-2,py+1);g.lineTo(px-3,py-1);g.moveTo(px,py+1);g.lineTo(px+1,py-2);}g.stroke();
      }
      if(area?.valid&&area.center===t)labels.push({t,px,py,name:area.name,city:terrain===16});
      if(rec[3]>2 && board.kind[t]>2)objects.push(t);
    }
    const path=(tiles,col,width,dash=[])=>{
      if(!tiles?.length)return;g.setLineDash(dash);g.beginPath();tiles.forEach((t,i)=>{const p=this.pixel(t);if(i)g.lineTo(...p);else g.moveTo(...p);});
      g.strokeStyle=col;g.lineWidth=width;g.lineJoin='round';g.lineCap='round';g.stroke();g.setLineDash([]);
    };
    if(lines){
      for(const line of [...lines].sort((a,b)=>Number(a.slot===active)-Number(b.slot===active))){
        const focus=line.slot===active;
        if(!line.result)continue;
        if(focus&&line.base&&line.base.tiles.some((t,i)=>line.result.tiles[i]!==t))
          path(line.base.tiles,'#52635a',2,[4,4]);
        path(line.result.tiles,'#fff6d9',focus?5:3.5);path(line.result.tiles,line.color,focus?3:1.8);
        const [px,py]=this.pixel(line.to);g.beginPath();g.arc(px,py,focus?5:3,0,2*Math.PI);
        g.fillStyle=line.color;g.fill();g.strokeStyle='white';g.lineWidth=1;g.stroke();
      }
    }else{
    const changed=!result||!base||result.tiles.length!==base.tiles.length||result.tiles.some((t,i)=>t!==base.tiles[i]);
    if(changed&&base)path(base.tiles,'#586c61',2.6,[4,4]);
    if(result){
      path(result.tiles,'#775e33',5.2);path(result.tiles,'#ffda67',3.2);
      if(s>=12){g.fillStyle='#fff0aa';for(const t of result.tiles){const [x,y]=this.pixel(t);g.beginPath();g.arc(x,y,1.35,0,Math.PI*2);g.fill();}}
    }
    }
    labels.sort((a,b)=>Number(a.city)-Number(b.city));
    this.hitLabels=[];
    if(overview)labels.sort((a,b)=>Number(['광릉','수춘','건업','성도','장안','낙양'].includes(b.name))-Number(['광릉','수춘','건업','성도','장안','낙양'].includes(a.name)));
    for(const {px,py,name,city,t} of labels){
      if(overview){
        if(px<0||py<0||px>w||py>h)continue;
        g.fillStyle='#324d42';g.beginPath();g.arc(px,py,2.6,0,Math.PI*2);g.fill();
        g.font='600 10px "Malgun Gothic",sans-serif';const width=g.measureText(name).width+5;
        const left=px+4,top=py-8;
        if(this.hitLabels.some(([x,y,ww,hh])=>left<x+ww+2&&left+width>x&&top<y+hh&&top+12>y))continue;
        g.strokeStyle='#f3f2df';g.lineWidth=3;g.strokeText(name,left,py+1);g.fillText(name,left,py+1);
        this.hitLabels.push([left,top,width,12,t]);continue;
      }
      if(!city&&s<10)continue;
      const main=base&&(base.tiles[0]===t||base.tiles.at(-1)===t);
      g.fillStyle=main?'#283f36':'#5d705d';g.strokeStyle='#faf4db';g.lineWidth=1;
      if(city){g.beginPath();g.moveTo(px-7,py+4);for(const [dx,dy] of [[-7,-5],[-4,-5],[-4,-2],[-1,-2],[-1,-6],[2,-6],[2,-2],[5,-2],[5,-5],[8,-5],[8,4]])g.lineTo(px+dx,py+dy);g.closePath();g.fill();g.stroke();}
      else{g.fillRect(px-2.5,py-2.5,5,5);}
      g.font=(main?'bold 15px':'600 11px')+' "Malgun Gothic", sans-serif';g.textBaseline='middle';
      if(main){const width=g.measureText(name).width;g.fillStyle='#29453b';g.fillRect(px+10,py-11,width+12,22);g.fillStyle='#fff9e6';g.fillText(name,px+16,py);}
      else{g.lineWidth=3;g.strokeStyle='#efefda';g.strokeText(name,px+6,py-5);g.fillStyle='#3f5546';g.fillText(name,px+6,py-5);}
      if(lines&&city)this.hitLabels.push([px+5,py-13,g.measureText(name).width+6,14,t]);
    }
    this.markers=[];
    const facilities=new Set([...objects,...board.plan.map(p=>p.tile)]);
    for(const t of facilities){
      const [x,y]=this.pixel(t);
      if(x< -6||y< -6||x>w+6||y>h+6)continue;
      const original=board.data.tiles[t][3]>2&&!board.removedWalls.has(t);
      const half=original?3:4;
      g.save();g.translate(x,y);g.rotate(Math.PI/4);
      g.fillStyle=board.kind[t]===16?'#472c86':original?'#74644f':'#ab583e';
      g.fillRect(-half,-half,half*2,half*2);g.strokeStyle='#fff6d6';g.lineWidth=1.3;
      g.strokeRect(-half,-half,half*2,half*2);g.restore();
      this.markers.push([t,x,y,(half+.65)*Math.SQRT2]);
    }
    if(selected!=null){const [px,py]=this.pixel(selected);hex(px,py);g.strokeStyle='#884633';g.lineWidth=2.8;g.stroke();}
    if(origin!=null){const [px,py]=this.pixel(origin);g.beginPath();g.arc(px,py,Math.max(8,s*.7),0,2*Math.PI);g.strokeStyle='#a34c21';g.lineWidth=3;g.stroke();}
    this.onDraw();
  }
}
