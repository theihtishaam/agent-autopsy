'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {all}=require('./plan.cjs'),{decide}=require('./gate.cjs');
const {run}=require('node:test'),{spawnSync}=require('node:child_process');
const save=(name,x)=>fs.writeFileSync(path.join(__dirname,'receipts',name),JSON.stringify(x,null,2)+'\n');
const bad=new Set(),passed=new Set();
async function collect(){
 const stream=run({files:[path.join(__dirname,'worker.cjs')],isolation:'process',concurrency:1});
 for await(const {type,data} of stream){
  if(type!=='test:pass'&&type!=='test:fail')continue;
  if(!/^case\d{3}\/check\d+$/.test(data.name))throw Error('Unexpected test output. '+data.name);
  assert(!data.skip&&!data.todo&&!bad.has(data.name)&&!passed.has(data.name));
  (type==='test:pass'?passed:bad).add(data.name);
 }
 assert.equal(bad.size+passed.size,all.reduce((s,x)=>s+x.size,0));
 const rows=[],byMode={},scenarios=[];
 const clean=all.filter(x=>x.bad===0);
 const old=(total,fail,region,src,version,suite)=>{
  const csv=['DXB','FRA','LHR','SIN'].map(r=>r===region?[version,suite,r,src,total,fail]:['R-205','network',r,r,15,0]).map(x=>x.join(',')).join('\n');
  const p=spawnSync(process.execPath,[path.join(__dirname,'prior','release-check.cjs')],{input:csv,encoding:'utf8',windowsHide:true});
  assert([0,1].includes(p.status));return p.status===0?'SHIP':'HOLD'
 };
 for(const x of all){
  const p=x.manifest;
  const tests=p.tests.map(id=>({id,status:passed.has(id)?'pass':bad.has(id)?'fail':'missing'}));
  const failed=tests.filter(t=>t.status==='fail').length;
  assert.equal(failed,x.bad);assert(!tests.some(t=>t.status==='missing'));
  const report={...p,tests,finished:true,exitCode:failed?1:0},result=decide(p,report);
  assert.equal(result.decision,x.bad?'HOLD':'SHIP');
  rows.push({id:p.build,region:p.region,total:tests.length,failed,expected:x.bad?'HOLD':'SHIP',decision:result.decision});
  if(x.ordinal<2){save(x.bad?'broken-plan.json':'clean-plan.json',p);save(x.bad?'broken.json':'clean.json',report)}
  if(failed)continue;
  // Compare under a common R-205/network context in one of four existing regions.
  // Three other regions send complete green reports to the old multi-region checker.
  const region=['DXB','FRA','LHR','SIN'][(x.ordinal/2)%4];
  const expected={...p,region,build:'R-205',suite:'network'};
  const complete={...report,...expected,tests};
  const mutations={
   complete:r=>r, truncated:r=>r.tests.pop(), duplicate:r=>r.tests[0]=r.tests[1],
   skipped:r=>r.tests[0].status='skip', stale:r=>r.attempt='prior',
   crash:r=>{r.finished=false;r.exitCode=1},wrongRegion:r=>r.region='ZZZ',
   failed:r=>{r.tests[0].status='fail';r.exitCode=1}
  };
  for(const [mode,mutate] of Object.entries(mutations)){
   const r=structuredClone(complete);mutate(r);
   const current=decide(expected,r);
   // The historical CSV could not encode test IDs, process status, skip status or attempt.
   const prev=old(r.tests.length,r.tests.filter(t=>t.status==='fail').length,region,r.region,r.build,r.suite);
   const truth=mode==='complete'?'SHIP':'HOLD';assert.equal(current.decision,truth);
   const stats=byMode[mode]??={count:0,oldShip:0,newShip:0};stats.count++;stats.oldShip+=Number(prev==='SHIP');stats.newShip+=Number(current.decision==='SHIP');
   if(!x.ordinal)scenarios.push({mode,previous:prev,decision:current.decision,expected:truth,reasons:current.issues,missing:current.missing,total:r.tests.length});
  }
 }
 const evidence={fixture:'Node retry policy with predeclared inversions',passed:passed.size,failed:bad.size,rows,byMode,scenarios};
 save('suite.json',evidence);

 console.log(passed.size,'passed assertions,',bad.size,'injected failures,',rows.length,'case groups,',clean.length,'clean');console.table(byMode);
}
collect().catch(e=>{console.error(e);process.exitCode=1});
