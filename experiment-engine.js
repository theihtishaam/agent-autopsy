/* Shared deterministic experiment harness. Every number is computed from calls, never a screenshot. */
(function(root){
'use strict';
const cases = [
 {id:'region',name:'Region collision',title:'One cache key, two regions',prompt:'Inspect multiplayer join failures and connection timeouts before release',area:'network',targets:['DXB','FRA'],reports:[[200,0],[200,31]],expected:'HOLD',
 why:'The build and suite match, but the regions differ. Reusing the first answer hides a failing deployment.',
 fix:'Scope each cache entry to the release, suite and region. Require fresh evidence from each distinct region.'},
 {id:'repeat',name:'Duplicate work',title:'Three reviewers, one query',prompt:'Audit checkout purchase receipts and billing failures',area:'checkout',targets:['DXB','DXB','DXB'],reports:[[80,0]],expected:'SHIP',
 why:'Three review requests independently read the same immutable report and ask the model the same question.',
 fix:'Deduplicate exact requests before reading reports or asking the model to review them.'},
 {id:'missing',name:'Missing evidence',title:'Zero failures, zero tests',prompt:'Review login password sign in and authentication tests',area:'login',targets:['LHR','SIN'],reports:[[90,0],[0,0]],expected:'HOLD',
 why:'A completed query with zero failures can still represent a test suite that never ran.',
 fix:'Stop the release if a required suite has no observations. Never treat an empty report as a passing one.'},
 {id:'control',name:'Control',title:'A healthy deployment',prompt:'Check sign in and authentication before release',area:'login',targets:['SIN','FRA'],reports:[[55,0],[55,0]],expected:'SHIP',
 why:'Different regions can produce identical reports. Equal answers alone do not prove a cache collision.',
 fix:'Preserve both independent checks and permit the release. Distinguish identical values from mismatched provenance.'}
];
const training={
 network:['join server connection latency timeout','multiplayer network disconnect packet loss','lag socket connection timeouts multiplayer'],
 checkout:['billing payment store receipts','purchase card checkout refund','cart charged purchase transaction'],
 login:['password authentication account','sign in token session','credentials login password account']
};
const words=s=>s.toLowerCase().match(/[a-z]+/g)||[];
// Multinomial naive Bayes route classifier with add-one smoothing.
function classify(q){
 let docs=Object.entries(training).map(([a,s])=>[a,words(s.join(' '))]);
 const vocab=new Set(docs.flatMap(d=>d[1]));
 let tokens=words(q).filter(t=>vocab.has(t));
 if(!tokens.length)throw Error('Unknown suite');
 const scores=docs.map(([a,d])=>[a,tokens.reduce((n,t)=>n+Math.log((1+d.filter(w=>w===t).length)/(vocab.size+d.length)),0)]);
 return scores.sort((a,b)=>b[1]-a[1])[0][0];
}
const local=async(stage,input)=>({value:stage==='route'?classify(input.query):input.failed?'FAIL':'PASS',model:stage==='route'?'local-bayes':'count-rule'});
const direct=async(event,run)=>run({setAttribute(){},setAttributes(){}});
async function experiment(c,patched,{decide=local,span=direct,clock=()=>performance.now(),routeOnly=false}={}){
 if(routeOnly&&!patched)throw Error('The rule needs the scoped cache.');
 const cache=new Map(), evidence=[],events=[];
 const zero=clock();
 async function step(type,name,request,fn){
  const e={type,name,request,start:clock()-zero};
  events.push(e);
  try{e.result=await span(e,fn);return e.result}
  finally{e.ms=clock()-zero-e.start}
 }
 const route=await step('model','Select test suite',{query:c.prompt},()=>decide('route',{query:c.prompt}));
 const suite=route.value, release='R-104';
 if(!Object.hasOwn(training,suite))throw Error('Invalid test suite');
 const reports=new Map();
 c.targets.forEach((target,i)=>{
  const pair=c.reports[i];
  if(!pair&&reports.has(target))return;
  const valid=Array.isArray(pair)&&pair.length===2&&pair.every(n=>Number.isSafeInteger(n)&&n>=0)&&pair[1]<=pair[0];
  reports.set(target,valid?pair:[0,0]);
 });
 const targets=patched?[...new Set(c.targets)]:c.targets;
 for(const region of targets){
  const key=[release,suite,...(patched||c.id!=='region'?[region]:[])].join('/');
  const request={release,suite,region,key};
  const report=await step('tool','read_report',request,async s=>{
    const hit=cache.has(key);
    const [total,failed]=suite===c.area?reports.get(region):[0,0];
    const data=cache.get(key)||{total,failed,source:region};
    if(patched||c.id==='region')cache.set(key,data);
    s.setAttributes({'audit.region':region,'audit.source':data.source,'audit.cache_hit':hit,'audit.sample_size':data.total,'audit.source_mismatch':data.source!==region});
    return {...data,hit}
  });
  if(patched&&(report.total===0||report.source!==region)){
    evidence.push({region,...report,value:'BLOCK'});continue;
  }
  if(routeOnly){evidence.push({region,...report});continue}
  const facts={region,total:report.total,failed:report.failed};
  const answer=await step('model','Review '+region,facts,()=>decide('review',facts));
  if(!['PASS','FAIL'].includes(answer.value))throw Error('Invalid model result');
  evidence.push({region,...report,value:answer.value});
 }
 const verdict=await step('gate','Release gate',{expectedRegions:[...new Set(c.targets)],evidence},async()=>{
   if(routeOnly){
    if(!targets.length||suite!==c.area||targets.length!==evidence.length)return 'HOLD';
    const csv=evidence.map(r=>[release,suite,r.region,r.source,r.total,r.failed].join(',')).join('\n');
    return audit({release,suite:c.area,regions:targets},csv).status==='PASS'?'SHIP':'HOLD';
   }
   const complete=targets.length>0&&targets.every(t=>evidence.some(x=>x.region===t&&x.source===t&&x.total>0));
   const pass=evidence.every(x=>x.value==='PASS'&&(!patched||x.failed===0))&&(!patched||(complete&&suite===c.area));
   return pass?'SHIP':'HOLD';
 });
 const tools=events.filter(e=>e.type==='tool'), models=events.filter(e=>e.type==='model');
 const usage=models.map(m=>m.result.usage);
 return {id:c.id,patched,verdict,correct:verdict===c.expected,events,ms:clock()-zero,tools:tools.length,reads:tools.filter(e=>!e.result.hit).length,
  requests:models.length,conflicts:tools.filter(e=>e.request.region!==e.result.source).length,empty:tools.filter(e=>!e.result.total).length,
  tokens:usage.every(u=>u&&Number.isInteger(u.input)&&Number.isInteger(u.output))?usage.reduce((a,b)=>a+b.input+b.output,0):null};
}
// Rebuild every decision from the recorded model outputs and known fixture.
// This checks logical consistency only. It cannot authenticate a provider or Sentry.
async function verifyPair(data){
 const c=cases.find(item=>item.id===data?.caseId);
 const check=(ok)=>{if(!ok)throw Error('Inconsistent run')};
 check(c&&data.version===1&&['provider','local'].includes(data.source)&&Array.isArray(data.runs)&&data.runs.length===2);
 const live=data.source==='provider';
 const ms=n=>Number.isFinite(n)&&n>=0;
 const same=(a,b)=>{
   if(a===b)return true;
   if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
   const keys=Object.keys(a);
   return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
 };
 for(const [index,r] of data.runs.entries()){
  check(Array.isArray(r.events)&&r.events.length>=2&&r.events.length<=12&&ms(r.ms));
  if(live)check(Number.isSafeInteger(r.tokens)&&typeof r.traceId==='string'&&/^[0-9a-f]{32}$/i.test(r.traceId)&&!/^0+$/.test(r.traceId));
  const decisions=r.events.filter(e=>e.type==='model').map(e=>e.result);
  const decide=live?async()=>{
    const d=decisions.shift();
    check(d&&typeof d.model==='string'&&d.model.length>0&&d.model.length<=200&&d.usage);
    const {input,output}=d.usage;
    check([input,output].every(n=>Number.isSafeInteger(n)&&n>0));
    return {model:d.model,value:d.value,usage:{input,output}};
  }:local;
  const expected=await experiment(c,!!index,{decide});
  for(const k of ['id','patched','verdict','correct','tools','reads','requests','conflicts','empty','tokens'])check(r[k]===expected[k]);
  check(expected.events.length===r.events.length);
  let lastEnd=0;
  for(const [j,e] of r.events.entries()){
   const actual=expected.events[j];
   check(ms(e.start)&&ms(e.ms)&&e.start+.001>=lastEnd&&e.start+e.ms<=r.ms+.001);
   lastEnd=e.start+e.ms;
   check(e.type===actual.type&&e.name===actual.name&&same(e.request,actual.request)&&same(e.result,actual.result));
  }
 }
 if(live)check(data.runs[0].traceId.toLowerCase()!==data.runs[1].traceId.toLowerCase());
 return data;
}
function profile(run){
 const row={model:0,tool:0,input:0,output:0,slowest:0};
 run.events.forEach((event,i)=>{
  if(event.ms>run.events[row.slowest].ms)row.slowest=i;
  if(event.type==='model'){
   row.model+=event.ms;
   row.input+=event.result.usage.input;
   row.output+=event.result.usage.output;
  }else if(event.type==='tool')row.tool+=event.ms;
 });
 row.overhead=Math.max(0,run.ms-row.model-row.tool);
 return row;
}
// Keep the publishable draft separate from the private trace checklist.
// Only built-in labels, replayed decisions and validated numbers reach Markdown.
async function devReport(pairs,env={}){
 if(!Array.isArray(pairs)||!pairs.length)throw Error('Choose paired model reports');
 const rates=[env.INPUT_USD_PER_MILLION,env.OUTPUT_USD_PER_MILLION];
 const priced=rates.some(n=>n!==undefined);
 if(priced&&!rates.every(n=>typeof n==='string'&&/^\d+(\.\d+)?$/.test(n)&&Number(n)<=1e6))
   throw Error('Provide two valid nonnegative prices');
 const traces=new Set(),models=new Set();
 const totals=[0,1].map(()=>({correct:0,unsafe:0,wrongRoute:0,reads:0,ms:0,input:0,output:0}));
 const lines=['## Release decisions on synthetic reports','',
   'Each pair compares two runs on the same test case. The replay checks consistency. It cannot confirm delivery to Sentry or authenticate measurements.','',
   '| Case | Variant | Suite matches | Expected | Actual | Reads | Conflicts | Empty | Elapsed (ms) | Input | Output |',
   '|---|---|---|---|---|---:|---:|---:|---:|---:|---:|'];
 for(const pair of pairs){
   if(pair?.source!=='provider')throw Error('Model reports required');
   await verifyPair(pair);
   const fixture=cases.find(c=>c.id===pair.caseId);
   for(const [i,run] of pair.runs.entries()){
     const key=run.traceId.toLowerCase();
     if(traces.has(key))throw Error('Duplicate trace');
     traces.add(key);
     const t=totals[i],matches=run.events[0].result.value===fixture.area;
     const {input,output}=profile(run);
     for(const e of run.events)if(e.type==='model')models.add(e.result.model);
     t.correct+=Number(run.correct);
     t.unsafe+=Number(!run.correct&&run.verdict==='SHIP');
     t.wrongRoute+=Number(!matches);
     t.reads+=run.reads;t.ms+=run.ms;t.input+=input;t.output+=output;
     if(!Number.isSafeInteger(t.input+t.output)||t.ms>Number.MAX_SAFE_INTEGER)throw Error('Totals out of range');
     lines.push('| '+[fixture.name,i?'Patched':'Baseline',matches?'Yes':'No',fixture.expected,
       run.verdict,run.reads,run.conflicts,run.empty,run.ms.toFixed(1),input,output].join(' | ')+' |');
   }
 }
 if(models.size!==1)throw Error('Compare one model at a time');
 lines.push('','| Variant | Correct | Unsafe releases | Wrong suite | Reads | Mean elapsed (ms) | Total tokens | Estimated USD |',
   '|---|---:|---:|---:|---:|---:|---:|---:|');
 for(const [i,t] of totals.entries()){
   const cost=priced?((t.input*Number(rates[0])+t.output*Number(rates[1]))/1e6).toFixed(8):'Unknown';
   lines.push('| '+[i?'Patched':'Baseline',t.correct+' / '+pairs.length,t.unsafe,t.wrongRoute,t.reads,
     (t.ms/pairs.length).toFixed(1),t.input+t.output,cost].join(' | ')+' |');
 }
 if(totals.some(t=>t.wrongRoute))lines.push('','**Routing warning.** A run selected the wrong suite. A correct verdict on the wrong evidence does not validate the fix.');
 lines.push('',priced?'Inference estimate at $'+Number(rates[0])+' per million input tokens and $'+Number(rates[1])+' per million output tokens. Hardware, hosting, discounts and tracing are excluded.':'No token rates supplied. Cost is unknown.',
   '','These examples target specific failure modes. The results cannot predict a production incident rate.','');
 return lines.join('\n');
}
// Keep self-contained. The exact same function is exported in the Node CLI.
function audit(policy,csv){
 const bad=()=>{throw Error('Use one release and suite, unique regions and whole counts. Check the six columns on each line.')};
 const valid=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$/.test(x);
 if(!policy||!valid(policy.release)||!valid(policy.suite)||!Array.isArray(policy.regions)||!policy.regions.length||policy.regions.length>100||
  policy.regions.some(x=>!valid(x))||new Set(policy.regions).size!==policy.regions.length||typeof csv!=='string'||csv.length>65000)bad();
 const byRegion=new Map();
 for(const line of csv.trim().split(/\r?\n/)){
  if(!line.trim())continue;
  const fields=line.split(',').map(x=>x.trim());
  if(fields.length!==6||!fields.slice(0,4).every(valid)||!fields.slice(4).every(x=>/^(0|[1-9][0-9]{0,8})$/.test(x)))bad();
  const [release,suite,target,source,total,failed]=fields;
  if(!policy.regions.includes(target)||+failed>+total)bad();
  const issues=[];
  if(release!==policy.release)issues.push('wrong build '+release);
  if(suite!==policy.suite)issues.push('wrong suite '+suite);
  if(source!==target)issues.push('source '+source);
  if(!+total)issues.push('empty suite');
  if(+failed)issues.push(failed+' of '+total+' failed');
  if(byRegion.has(target))issues.push('duplicate result');
  byRegion.set(target,issues);
 }
 const checks=policy.regions.map(region=>{
  const issues=byRegion.get(region)||['no report'];
  return {region,issues,action:!issues.length?'Keep':issues.length===1&&issues[0].endsWith(' failed')?'Investigate':'Rerun'};
 });
 const keep=checks.filter(x=>x.action==='Keep').length;
 return {status:keep===checks.length?'PASS':'HOLD',keep,checks};
}
function guardFile(policy){
 audit(policy,'');
 return "'use strict';\n// node release-check.cjs < reports.csv  (release,suite,requested,source,total,failed; no header)\n"+
 audit.toString()+'\nconst policy='+JSON.stringify({release:policy.release,suite:policy.suite,regions:policy.regions})+';\n'+
 "try {const result=audit(policy,require('node:fs').readFileSync(0,'utf8')); console.log(JSON.stringify(result,null,2)); process.exitCode=result.status==='PASS'?0:1;} catch {console.error('Invalid evidence or policy. Check the input format.');process.exitCode=2;}\n";
}
const api={audit,guardFile,profile,cases,experiment,classify,local,verifyPair,devReport};
if(typeof module!=='undefined')module.exports=api;else root.Autopsy=api;
})(globalThis);
