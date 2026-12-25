'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const original=require('./evidence.json'),verify=require('./verify-study.cjs');
const {cases,experiment}=require('./experiment-engine');
test('replay all 24 recorded runs from score order and tool results',async()=>{const s=await verify(original);assert.equal(s.changes,7);assert.deepEqual(s.stats.map(x=>x.tokens),[821,821,280])});
for (const [key,mutate] of [
 ['unchanged letter with incorrect yes/no decoding',r=>r[1].spans[4].choice='PASS'],
 ['counterfeit routing result',r=>r[0].spans[0].scores.reverse()],
 ['wrong region',r=>r[0].spans[3].source='DXB'],
 ['lost condition',r=>r.pop()],
 ['duplicate observations',r=>r[1]=r[0]],
 ['missing step',r=>r[2].spans.shift()],
 ['skipped failure',r=>r[5].verdict='SHIP'],
 ['underreported tokens',r=>r[0].tokens--],
 ['negative latency',r=>r[1].ms=-1],
 ['fabricated score winner',r=>r[1].spans[4].scores.reverse()]
])test('reject '+key,async()=>{const d=structuredClone(original);mutate(d.runs);await assert.rejects(verify(d))});
test('route only, 201 counts and no model review',async()=>{
 for(let n=0;n<=200;n++){
  const c={...cases[0],reports:[[200,0],[200,n]]};
  const r=await experiment(c,true,{routeOnly:true,decide:async stage=>{assert.equal(stage,'route');return {value:'network'}}});
  assert.equal(r.verdict,n?'HOLD':'SHIP');assert.equal(r.requests,1);assert.equal(r.reads,2);
 }
});
test('wrong suite stays blocked without model reviews',async()=>{
 const a=await experiment(cases[0],true,{routeOnly:true,decide:async()=>({value:'login'})});assert.equal(a.verdict,'HOLD');
});
test('missing observations stay blocked',async()=>{assert.equal((await experiment(cases[2],true,{routeOnly:true})).verdict,'HOLD')});
test('direct checking requires a scoped cache',async()=>await assert.rejects(experiment(cases[0],false,{routeOnly:true})));

