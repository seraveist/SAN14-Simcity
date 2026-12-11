"""Verify CE departure mobility on a private Unicorn copy. Never writes game memory.

Uses the original local analysis library, like trace_ce_routes.py. Synthetic tests
supply an aggregate policy level and officer age at the native reader return sites;
the original lookup, trait aggregation and mobility instructions are unchanged.
"""
import argparse,json,struct,gzip,hashlib,sys
from pathlib import Path
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--analysis-dir',type=Path,required=True)
source=p.add_mutually_exclusive_group(required=True)
source.add_argument('--pid',type=int)
source.add_argument('--snapshot',type=Path)
p.add_argument('--output',type=Path,required=True)
p.add_argument('--cache-output',type=Path)
a=p.parse_args()
sys.dont_write_bytecode=True
sys.path.insert(0,str(a.analysis_dir.resolve()))
from build_board import Engine,Snapshot
from check_wall_preview import GameReader
from unicorn import UC_HOOK_CODE
from unicorn.x86_const import *

class Probe(Engine):
    query_functions=Engine.query_functions|{0x2b2550,0x2b24d0,0x41e4b0,0x22e2a0,0x232030,0x22b870}
    def __init__(self,game,cache):
        super().__init__(game,cache);self.record=None
        def hook(vm,at,*_):
            if self.record is None:return
            r=self.record;off=at-self.base
            def v(reg):return vm.reg_read(reg)
            def f(reg):return struct.unpack('<f',struct.pack('<I',v(reg)&0xffffffff))[0]
            if off==0x2b26c0:r.update(formationBase=v(UC_X86_REG_RBP),policyPercent=v(UC_X86_REG_RAX)&0xffffffff)
            if off==0x2b2706:
                values=struct.unpack('<127i',self.get(v(UC_X86_REG_RSP)+0x40,508))
                r['effects']={str(i):value for i,value in enumerate(values) if value}
            if off==0x2b2758:r.update(effectTotal=v(UC_X86_REG_RBX)&0xffffffff,effectClamped=v(UC_X86_REG_RCX)&0xffffffff)
            if off==0x2b28c6:
                r['factors']={str(i):f(globals()['UC_X86_REG_XMM'+str(i)]) for i in [6,13,10,12,14,11,9]}
        for off in [0x2b26c0,0x2b2706,0x2b2758,0x2b28c6]:self.vm.hook_add(UC_HOOK_CODE,hook,begin=self.base+off,end=self.base+off)
    def init_unit(self,officer,form):
        self.set(self.work+0x2400,struct.pack('<5I',officer,0,1000,form,12))
        self.call(0x355070,self.work+0x2000,self.work+0x2400)
    def speed(self,form,tile=0):
        self.record={};self.call(0x2b2550,self.work+0x2000,self.q(self.root+0x77428+8*form),0,0,tile)
        r=self.record;self.record=None
        r['speed']=struct.unpack('<f',struct.pack('<I',self.vm.reg_read(UC_X86_REG_XMM0)&0xffffffff))[0]
        return r


game=GameReader(a.pid) if a.pid else Snapshot(a.snapshot)
cache=dict(getattr(game,'pages',{}));vm=Probe(game,cache)
if hashlib.sha256(vm.get(vm.base+0x2b2550,64)).hexdigest()!='7222b288fc438ae0848cd90a111d1d563887e8dc4959785d2f249e7bc19fb0ed':raise ValueError('Unexpected CE mobility code')
level=0;age=60
def policy(v,*_):v.reg_write(UC_X86_REG_RAX,level)
def years(v,*_):v.reg_write(UC_X86_REG_RAX,age)
vm.vm.hook_add(UC_HOOK_CODE,policy,begin=vm.base+0x41e6bf,end=vm.base+0x41e6bf)
vm.stub(0x22b870,years)
person=vm.q(vm.root+0x158+8*618)
records=[]
try:
    vm.init_unit(618,6)
    force=vm.call(0x22e2a0,vm.work+0x2000)
    vm.set(force+0x193,b'\0')
    tile=vm.work+0x6000
    vm.set(tile,vm.get(vm.q(vm.root+0xe270+18225*8),32))
    def run(form,policy_level=0,traits=(),active=True,terrain=1,years_old=60,confused=False,crane=False):
        global level,age
        level=policy_level;age=years_old
        vm.set(person+0x118,struct.pack('<5H',*(list(traits)+[0]*5)[:5]))
        vm.init_unit(618,form if form<11 else 6)
        vm.set(person+0x184,struct.pack('<H',31 if active else 0))
        vm.set(vm.work+0x2140,bytes([int(confused)]))
        vm.set(force+0x193,bytes([2 if crane else 0]))
        vm.set(tile+0x10,bytes([terrain]))
        row=dict(form=form,policyLevel=level,traits=list(traits),active=active,terrain=terrain,age=age,confused=confused,crane=crane)
        row.update(vm.speed(form,tile));records.append(row)
    for form in [*range(1,15)]:
        for lv in [0,1,2,3,5,10]:run(form,lv)
    for terrain in range(1,19):
        for form in [6,7,12,14]:run(form,5,terrain=terrain)
    for trait in [4,14,19,65,68,69,70,97,144,159,160,161,166,167,172,177,188,198,207]:
        for active in [False,True]:
            for form in [6,8,12]:run(form,5,[trait],active)
    for age0 in [49,50,59,60,64,65,69,70,79,80,89,90,100]:
        for traits in [[144],[177],[144,177]]:run(6,5,traits,years_old=age0)
    for traits in [[4,166],[4,161],[19,167],[4,166,198],[144,166],[68,70,161]]:run(6,5,traits)
    run(5,5,crane=True)
    run(6,5,[188],confused=True)
    out={'build':'CE KO 1.0.2','mode':'departure preview, original function 0x2b2550 with flags 0,0','conditions':'Policy aggregate level and age supplied in the offline emulator; all trait aggregation, lookup tables, clamp and float arithmetic execute original instructions.', 'cases':[{k:v for k,v in x.items() if k not in ['effects','factors','effectClamped','formationBase']} for x in records]}
    a.output.write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print('Original mobility cases:',len(records))
    if a.cache_output:
        if a.cache_output.resolve().is_relative_to(Path(__file__).resolve().parents[1]):raise ValueError('Store memory pages outside the repository')
        with gzip.open(a.cache_output,'wb') as f:
            f.write(struct.pack('<QQI',game.base,game.root,len(cache)))
            for addr,raw in sorted(cache.items()):f.write(struct.pack('<Q',addr)+raw)
finally:
    if a.pid:game.close()
