'use strict';
// Offline independent check. No model, service or package downloads.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {audit,experiment,cases}=require('./experiment-engine');
const {summarize}=require('./experiment');
const counts=[0,1,2,10,31,100,199,200],arms=['original','reversed','rule'];
async function verify(d){
 assert.equal(d.version,1);assert.equal(d.verifiedTransactions,24);assert.equal(d.model,'Xenova/flan-t5-small');assert.equal(d.runs.length,24);
 const expected=new Set(counts.flatMap(n=>arms.map(a=>n+'/'+a)));
 let steps=0;
 for(const [index,r] of d.runs.entries()){
  assert(expected.delete(r.failed+'/'+r.mode),'duplicate or unexpected run');
  assert.equal(r.failed,counts[Math.floor(index/3)]);assert.equal(r.order,1+index%3);
  assert.equal(r.mode,arms[(Math.floor(index/3)+index%3)%3]);
  const reduced=r.mode==='rule',events=r.spans,expectedOps=reduced?['chat','execute_tool','execute_tool','gate']:['chat','execute_tool','chat','execute_tool','chat','gate'];
  assert.deepEqual(events.map(s=>s.op),expectedOps.map(op=>op==='gate'?'audit.gate':'gen_ai.'+op));
  const replies=events.filter(s=>s.op==='gen_ai.chat');
  assert.equal(replies.length,reduced?1:3);
  const reports=events.filter(s=>s.op==='gen_ai.execute_tool');
  for(const [i,e] of reports.entries()){
   const area=i?'FRA':'DXB';assert.equal(e.requested,area);assert.equal(e.source,area);assert.equal(e.total,200);assert.equal(e.failed,i?r.failed:0);
   assert.equal(e.key,'R-104/network/'+area);
  }
  let tokens=0;
  for(const [k,m] of replies.entries()){
   const choices=!k?['network','checkout','login']:r.mode==='reversed'&&k===2?['FAIL','PASS']:['PASS','FAIL'];
   assert.equal(m.scores.length,choices.length);assert(m.scores.every(Number.isFinite));
   const best=m.scores.indexOf(Math.max(...m.scores));assert.equal(m.letter,'ABC'[best]);assert.equal(m.choice,choices[best]);
   assert(Number.isSafeInteger(m.input)&&m.input>0);assert.equal(m.output,1);tokens+=m.input+m.output;
  }
  assert.equal(tokens,r.tokens);assert(Number.isFinite(r.ms)&&r.ms>0);assert(events.every(e=>Number.isFinite(e.ms)&&e.ms>=0));
  assert(events.reduce((n,e)=>n+e.ms,0)<=r.ms+.02);steps+=1+events.length;
  const verdict=(!r.failed&&replies[0].choice==='network'&&replies.slice(1).every(x=>x.choice==='PASS'))?'SHIP':'HOLD';
  assert.equal(r.verdict,verdict);assert.equal(events.at(-1).choice,verdict);
  const fixture={...cases[0],reports:[[200,0],[200,r.failed]],expected:r.failed?'HOLD':'SHIP'};
  let k=0;
  const replay=await experiment(fixture,true,{routeOnly:reduced,decide:async()=>({value:replies[k++].choice})});
  assert.equal(replay.verdict,verdict);assert.equal(k,replies.length);
 }
 assert.equal(expected.size,0);assert.equal(steps,152);
 const summary=summarize(d.runs);
 return {trials:d.runs.length,steps,changes:summary.flips,stats:summary.stats};
}
module.exports=verify;
if(require.main===module)verify(JSON.parse(fs.readFileSync(process.argv[2]||path.join(__dirname,'evidence.json'),'utf8'))).then(result=>{console.log('Verified internal consistency and decision replay. This does not authenticate origin.');console.table(result.stats);console.log(result.trials+' runs, '+result.steps+' steps including roots, '+result.changes+' changed verdicts.')}).catch(e=>{console.error(e.message);process.exitCode=1});

