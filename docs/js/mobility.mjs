// CE KO 1.0.2 departure-preview arithmetic, verified against the original function.
// Conditional traits and field-only modifiers are excluded by that call mode.
const f=Math.fround;
export const formations=[
  [1,'어린',14],[2,'봉시',20],[3,'안행',12],[4,'방원',13],[5,'학익',16],
  [6,'장사',18],[7,'추행',26],[8,'정란',9],[9,'충차',10],[10,'투석',12],[14,'사이',26]
];
export const ships=[[11,'주가',10],[12,'몽충',20],[13,'누선',30]];
const bases=new Map([...formations,...ships].map(([id,,base])=>[id,base]));
const navalPolicy=[0,3,5,7,10,15,20,25,30,40,50];
export const previewTraits=[[166,'질풍'],[198,'탈주'],[144,'확삭'],[177,'숙장'],[188,'경망']];
export const defaultUnit=Object.freeze({formation:6,ship:12,policyLevel:5,navalPolicyLevel:0,traits:Object.freeze([]),age:60,confused:false,crane:false});
export function normalizeUnit(value=defaultUnit){
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('부대 조건을 확인하세요.');
  const unit={...defaultUnit,...value};
  if(!formations.some(([id])=>id===unit.formation)||!ships.some(([id])=>id===unit.ship))throw new Error('진형과 선박을 확인하세요.');
  for(const key of ['policyLevel','navalPolicyLevel'])if(!Number.isInteger(unit[key])||unit[key]<0||unit[key]>10)throw new Error('정책 레벨은 0~10입니다.');
  if(!Array.isArray(unit.traits)||unit.traits.length>5||new Set(unit.traits).size!==unit.traits.length||unit.traits.some(id=>!previewTraits.some(t=>t[0]===id)))throw new Error('개성 선택을 확인하세요.');
  if(!Number.isInteger(unit.age)||unit.age<0||unit.age>150||typeof unit.confused!=='boolean'||typeof unit.crane!=='boolean')throw new Error('연령과 부대 상태를 확인하세요.');
  return {formation:unit.formation,ship:unit.ship,policyLevel:unit.policyLevel,navalPolicyLevel:unit.navalPolicyLevel,
    traits:[...unit.traits],age:unit.age,confused:unit.confused,crane:unit.crane};
}
export function traitTotal(unit){
  let total=0;
  if(unit.traits.includes(166))total+=9;
  if(unit.traits.includes(198))total+=6;
  if(unit.traits.includes(188)&&unit.confused)total+=8;
  if((unit.traits.includes(144)||unit.traits.includes(177))&&unit.age>=60)total+=unit.age<65?4:unit.age<70?5:unit.age<80?6:unit.age<90?7:8;
  return Math.max(-10,Math.min(10,total));
}
export function effectiveSpeed(unit,formation,terrain=2){
  let base=bases.get(formation);
  if(base===undefined)throw new Error('지원하지 않는 진형입니다.');
  if(formation===5&&unit.crane)base+=2;
  const policy=formation<=10?unit.policyLevel*2:formation<=13?navalPolicy[unit.navalPolicyLevel]:0;
  const formationSpeed=f(f(base*(100+policy))/f(100));
  const traitFactor=f(f(f(5*traitTotal(unit))/f(100))+f(1));
  let speed=f(traitFactor*formationSpeed);
  speed=f(speed*f(f(240)/f(225)));
  const mountain=[5,6,8,9,10,11].includes(terrain);
  speed=f(speed*f(mountain&&(formation===6||formation===14)?1.5:1));
  return speed;
}
export const terrainRaw=Object.freeze([0,225,150,300,375,450,525,750,450,525,600,375,375,450,300,150,150,150,150,0,0,0,0,0,300]);
export function createProfile(value=defaultUnit){
  const unit=normalizeUnit(value),terrain={};
  for(let id=1;id<terrainRaw.length;id++)if(terrainRaw[id])terrain[id]={raw:terrainRaw[id],speed:effectiveSpeed(unit,[14,24].includes(id)?unit.ship:unit.formation,id)};
  // The original heuristic uses a temporary ROAD hex, irrespective of the origin.
  return {baseSpeed:effectiveSpeed(unit,unit.formation,2),terrain};
}
export function edgeCost(input){
  if(!input||!Number.isFinite(input.raw)||!Number.isFinite(input.speed)||input.raw<=0||input.speed<=0)throw new Error('지형 이동 조건을 확인하세요.');
  return Math.trunc(f(f(input.raw)/f(input.speed)));
}
export function heuristicFactor(profile){
  const road=f(profile.terrain[2].raw),speed=f(profile.baseSpeed);
  if(!Number.isFinite(speed)||speed<=0)throw new Error('기동 값을 확인하세요.');
  return f(road/Math.min(road,speed));
}
