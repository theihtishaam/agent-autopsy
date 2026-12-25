'use strict';
const {test,before}=require('node:test');
const assert=require('node:assert/strict');
const {sweep,summarize}=require('./stress.cjs');
const {spawnSync}=require('node:child_process');
const {readFileSync}=require('node:fs');
const path=require('node:path');
let rows;
before(async()=>{rows=await sweep()});
test('both cache scopes cover all 201 distinct counts',()=>{
  for(const scope of [false,true]) assert.deepEqual(rows.filter(r=>r.scoped===scope).map(r=>r.failed),Array.from({length:201},(_,i)=>i));
});
test('the shared key corrupts provenance even when both counts are zero',()=>{
  for(const r of rows.filter(x=>!x.scoped)){
    assert.equal(r.conflicts,1);assert.equal(r.reported,0);assert.equal(r.actual,'SHIP');
    assert.equal(r.guarded,'HOLD');
  }
});
test('the scoped key restores all counts and the real gate agrees with the independent guard',()=>{
  for(const r of rows.filter(x=>x.scoped)){
    assert.equal(r.conflicts,0);assert.equal(r.reported,r.failed);
    assert.equal(r.actual,r.expected);assert.equal(r.guarded,r.expected);
    assert.equal(r.unguarded,'SHIP');
  }
});
test('only the combined repair preserves both the clean and the failing cases',()=>{
  assert.deepEqual(summarize(rows).map(r=>[r.cases,r.unsafeShips,r.cleanHolds,r.sourceConflicts]),
    [[201,200,0,201],[201,0,1,201],[201,200,0,0],[201,0,0,0]]);
});
test('the exported CI command distinguishes PASS, HOLD and invalid input',()=>{
  for(const [sample,code] of [['pass',0],['hold',1],['invalid',2]]){
    const input=code===2?'bad,line':readFileSync(path.join(__dirname,'ci',sample+'.csv'));
    const result=spawnSync(process.execPath,[path.join(__dirname,'ci','release-check.cjs')],{input,encoding:'utf8'});
    assert.equal(result.status,code,result.stderr);
    if(code!==2)assert.equal(JSON.parse(result.stdout).status,code?'HOLD':'PASS');
  }
});
