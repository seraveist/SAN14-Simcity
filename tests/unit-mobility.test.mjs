import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {defaultUnit,normalizeUnit,effectiveSpeed,createProfile} from '../docs/js/mobility.mjs';
const fixture=JSON.parse(readFileSync(new URL('./support/ce-mobility-cases.json',import.meta.url)));
test('원본 함수의 정책·진형·조건부 개성 제외·중첩·연령·위보·학익 보정 317조건 일치',()=>{
  assert.equal(fixture.cases.length,317);
  for(const row of fixture.cases){
    // Keep the raw IDs here: conditional traits must contribute zero in preview mode.
    const unit={...defaultUnit,traits:row.traits,policyLevel:row.policyLevel,navalPolicyLevel:row.policyLevel,
      age:row.age,confused:row.confused,crane:row.crane};
    assert.equal(effectiveSpeed(unit,row.form,row.terrain),row.speed,JSON.stringify(row));
  }
});
test('부대 조건의 저장 호환, 독립 복사, 잘못된 입력 거부',()=>{
  assert.deepEqual(normalizeUnit(),normalizeUnit({}));
  const a=normalizeUnit(),b=normalizeUnit();a.traits.push(166);assert.deepEqual(b.traits,[]);
  for(const bad of [null,[],{formation:0},{ship:6},{policyLevel:11},{policyLevel:1.5},{navalPolicyLevel:-1},
    {traits:[166,166]},{traits:[999]},{traits:null},{age:NaN},{age:151},{confused:1},{crane:'yes'}])assert.throws(()=>normalizeUnit(bad));
  const saved={...a,formation:7,navalPolicyLevel:10,age:90};
  assert.deepEqual(createProfile(JSON.parse(JSON.stringify(saved))),createProfile(saved));
});
