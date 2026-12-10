// Read-only browser counterpart of Preview.route for the CE KO 1.0.2 fixture.
const regs = ['RCX', 'RDX', 'R8', 'R9'];
const work = 0x18700000, stack = 0x18600000, end = work + 0x100;
const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const u64 = (bytes, offset=0) => Number(view(bytes).getBigUint64(offset, true));
function packed(values, stride) {
  const bytes = new Uint8Array(values.length * stride), dv = view(bytes);
  values.forEach((v,i) => stride === 8 ? dv.setBigUint64(i*stride,BigInt(v),true) : dv.setUint32(i*stride,v,true));
  return bytes;
}

export function loadFixture(bytes) {
  const dv = view(bytes), base = u64(bytes), root = u64(bytes,8), count = dv.getUint32(16,true);
  if (20+count*4104 !== bytes.length) throw new Error('지도 기록 크기가 다릅니다.');
  const blocks=[];
  for (let i=0; i<count; ++i) {
    const pos=20+4104*i, at=u64(bytes,pos);
    const perm=(at >= base+0x1000 && at < base+0x1220000) ? 5 : 3;
    const page=bytes.subarray(pos+8,pos+4104);
    const prev=blocks.at(-1);
    if (prev && prev.at+4096*prev.pages.length===at && prev.perm===perm) prev.pages.push(page);
    else blocks.push({at,perm,pages:[page]});
  }
  return {base,root,blocks:blocks.map(({at,perm,pages})=>{
    const bytes=new Uint8Array(4096*pages.length);
    pages.forEach((v,i)=>bytes.set(v,4096*i));
    return {at,perm,bytes};
  })};
}

export function route(uc, fixture, unit, plan) {
  const e=new uc.Unicorn(uc.ARCH_X86,uc.MODE_64);
  const {base,root}=fixture;
  let phase='지도 준비', cursor=work+0x10000, hook;
  const write=(at,bytes)=>e.mem_write(at,bytes);
  const read=(at,size)=>e.mem_read(at,size);
  const ptr=at=>u64(read(at,8));
  const q=(at,...values)=>write(at,packed(values,8));
  const ints=(at,...values)=>write(at,packed(values,4));
  const reg=(name,value)=>e.reg_write_i64(uc['X86_REG_'+name],value);
  const rreg=name=>Number(e.reg_read_i64(uc['X86_REG_'+name]));
  function call(offset,...args) {
    args.forEach((a,i)=>reg(regs[i],a));
    const sp=stack+0xff008;
    reg('RSP',sp); q(sp,end,0,0,0,0); e.reg_write_i32(uc.X86_REG_EFLAGS,2);
    e.emu_start(base+offset,end,0,0);
    if (rreg('RIP')!==end) throw new Error('경로 계산이 끝나지 않았습니다.');
  }
  try {
    for (const block of fixture.blocks) {
      e.mem_map(block.at,block.bytes.length,block.perm);
      write(block.at,block.bytes);
    }
    e.mem_map(stack,0x100000,3); e.mem_map(work,0x2000000,3); e.mem_protect(work,0x1000,5);
    // With the 2.1.4 web interpreter this long straight-line officer copy causes
    // a WASM bounds fault during translation. Run the same two position-independent
    // copy instructions in a separate translation block in the private VM.
    const site=base+0x96da, other=base+0x3100000, copy=read(site,8);
    if(!copy.every((v,i)=>v===[15,16,66,100,15,17,65,100][i])) throw new Error('CE 빌드 불일치');
    const jump=(from,to)=>Uint8Array.of(0xe9,...packed([to-from-5],4));
    e.mem_map(other,4096,5);
    write(other,Uint8Array.of(...copy,...jump(other+8,site+8))); write(site,jump(site,other));
    const ret=Uint8Array.of(0xc3);
    for (const off of [0x3f90e0,0x3f9170,0x3f93a0,0xffbf34]) write(base+off,ret);
    for (const off of [0xffaca0,0xffacc4]) write(base+off,Uint8Array.of(0x31,0xc0,0xc3));
    for (const off of [0x13430d8,0x1343328]) q(base+off,work+0x200);
    write(work+0x200,ret);
    hook=e.hook_add(uc.HOOK_CODE,()=>{
      const n=rreg('RCX'), at=cursor;
      cursor+=Math.ceil(Math.max(16,n)/16)*16;
      if (cursor>work+0x2000000) throw new Error('임시 메모리 한도 초과');
      reg('RAX',at);
    },null,base+0x3f90e0,base+0x3f90e0);
    const tlsIndex=view(read(base+0x3ec1b3+0x24081bd,4)).getUint32(0,true);
    reg('GS_BASE',work+0x8000); q(work+0x8058,work+0x9000);
    q(work+0x9000+8*tlsIndex,work+0xb000); ints(work+0xb010,0x7fffffff);
    const hexes=ptr(root+0xe270), objects=ptr(root+0x6da98);
    let free=62;
    for (const {tile,kind,force} of plan) {
      const hx=hexes+tile*32;
      let slot=view(read(hx+26,2)).getUint16(0,true);
      if (!slot) {
        while (free<=3000 && read(objects+free*32+18,1)[0]) ++free;
        if (free>3000) throw new Error('시설 슬롯 소진');
        slot=free++;
      }
      const facility=ptr(root+0x73958+8*kind);
      const hp=view(read(facility+0x30,2)).getUint16(0,true);
      const descriptor=new Uint8Array(16), dv=view(descriptor);
      dv.setUint16(0,tile,true); descriptor[2]=kind; descriptor[3]=force;
      dv.setUint16(4,hp,true); descriptor[6]=1; write(objects+slot*32+16,descriptor);
      write(hx+26,Uint8Array.of(slot&255,slot>>8));
    }
    const [person,src,dst]=unit;
    const param=work+0x2400, out=work+0x2600, panel=work+0x3000, slot=work+0x3500, ends=work+0x3800;
    phase='부대'; ints(param,person,0,1000,6,12); call(0x355070,work+0x2000,param);
    if(view(read(work+0x202a,2)).getUint16(0,true)!==src) throw new Error('출진지 불일치');
    ints(param-4+0x6c,1); q(ends,hexes+32*src,hexes+32*dst);
    q(panel,ends,ends+16); q(panel+0x18,out,out+16); q(slot,param-4); q(panel+0x30,slot,slot+8);
    phase='경로'; call(0x7c5000,panel,0,0);
    const result=read(out,16), count=view(result).getUint32(8,true);
    if (count===0) return null;
    if (count>1320) throw new Error('경로 길이 오류');
    const dv=view(read(u64(result),count*4)), tiles=Array.from({length:count},(_,i)=>dv.getUint32(i*4,true));
    if (tiles[0]!==src || tiles.at(-1)!==dst) throw new Error('경로 양 끝 불일치');
    phase='일수'; call(0x7c7350,panel);
    return {tiles,days:view(read(param-4+0x70,4)).getUint32(0,true)};
  } catch (err) {
    throw new Error(phase+' · '+String(err)+' @'+(rreg('RIP')-base).toString(16));
  } finally {
    if (hook) e.hook_del(hook);
    e.close();
  }
}
