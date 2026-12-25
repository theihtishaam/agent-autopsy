const test=require('node:test'),assert=require('node:assert/strict');
const {cases,experiment,classify,local,verifyPair}=require('./engine.js');
const {provider,record}=require('./live.cjs');
const {fixtures,compare}=require('./compare.cjs');
test('offline comparison counts all four outcomes without provider evidence',async()=>{
 const output=await compare(await fixtures());
 assert.match(output,/Baseline got 2 of 4 decisions right, with 2 unsafe releases, 8 report reads and 13 model decisions/);
 assert.match(output,/Patched got 4 of 4 decisions right, with 0 unsafe releases, 7 report reads and 10 model decisions/);
 assert.doesNotMatch(output,/Estimated USD|Private trace/);
});
test('model comparison only estimates cost from explicit prices and separate traces',async()=>{
 let id=0;
 const collector={startSpan:async(o,fn)=>fn({setAttribute(){},setAttributes(){},spanContext:()=>({traceId:String(++id).padStart(32,'0')})})};
 const sample=await record(collector,cases[0],{MODEL_NAME:'fixture'},async(s,d)=>({...await local(s,d),model:'fixture',usage:{input:5,output:1}}));
 assert.match(await compare([sample]),/Cost is unknown/);
 const price={INPUT_USD_PER_MILLION:'2',OUTPUT_USD_PER_MILLION:'5'};
 assert.match(await compare([sample],price),/0\.00004500/);
 await assert.rejects(compare([sample],{INPUT_USD_PER_MILLION:'2'}));
 await assert.rejects(compare([sample,sample],price));
 await assert.rejects(compare([sample,...await fixtures()]));
 sample.runs[0].events[0].result.model='other';
 await assert.rejects(compare([sample],price));
});
for(const c of cases)test(c.name,async()=>{
 const a=await experiment(c,false),b=await experiment(c,true);
 assert.equal(classify(c.prompt),c.area);assert.equal(b.correct,true);
 assert.equal(a.verdict,'SHIP');assert.equal(b.tokens,null);
 assert.equal(a.conflicts,c.id==='region'?1:0);
 assert.equal(b.conflicts,0);
 await verifyPair(JSON.parse(JSON.stringify({caseId:c.id,version:1,source:'local',runs:[a,b]})));
 if(c.id==='repeat'){assert.equal(a.reads,3);assert.equal(b.reads,1);assert.equal(b.requests,2)}
 if(c.id==='missing')assert.equal(b.events.filter(e=>e.name==='Review SIN').length,0);
});
test('replay rejects a changed release verdict, count, timing, origin or step',async()=>{
 const c=cases[0];
 const sample={version:1,source:'local',caseId:c.id,runs:[await experiment(c,false),await experiment(c,true)]};
 for(const edit of [r=>r.verdict='HOLD',r=>r.reads=12,r=>r.events[2].ms=-1,r=>r.events[3].result.source='FRA',r=>r.events.pop()]){
  const bad=structuredClone(sample);edit(bad.runs[0]);await assert.rejects(verifyPair(bad));
 }
});
test('provider replay requires matching token counts and two separate trace IDs',async()=>{
 let i=0;
 const spans={startSpan:async(o,f)=>f({setAttributes(){},setAttribute(){},spanContext:()=>({traceId:String(++i).padStart(32,'0')})})};
 const sample=await record(spans,cases[1],{MODEL_NAME:'fixture'},async(stage,input)=>{
  const {value}=await local(stage,input);return {model:'fixture',value,usage:{input:9,output:1}};
 });
 await verifyPair(sample);
 sample.runs[1].tokens++;await assert.rejects(verifyPair(sample));sample.runs[1].tokens--;
 sample.runs[1].traceId=sample.runs[0].traceId;await assert.rejects(verifyPair(sample));
});
test('Partial, missing and malformed evidence blocks release',async()=>{
 for(const c of [{targets:[]},{reports:[[90,0]]},{reports:[[90,0],[-2,0]]},{reports:[[20,0],[0,0]]}]){
  const r=await experiment({...cases[3],...c},true);assert.equal(r.verdict,'HOLD');
 }
});
test('Bad model output cannot override reports',async()=>{
 const r=await experiment(cases[0],true,{decide:async(stage,input)=>stage==='review'?{value:'PASS'}:local(stage,input)});
 assert.equal(r.verdict,'HOLD');
 await assert.rejects(experiment(cases[0],true,{decide:async()=>({value:'bad'})}));
});
test('manual tracing contract with a test span collector',async()=>{
 const events=[];const stub={startSpan:async(o,f)=>{events.push(o);o.attributes??={};return f({setAttributes:x=>Object.assign(o.attributes,x),setAttribute:(k,v)=>o.attributes[k]=v,spanContext:()=>({traceId:String(events.length)})})}};
 const data=await record(stub,cases[0],{MODEL_NAME:'fixture'},async(s,i)=>({...await local(s,i),usage:{input:5,output:1}}));
 assert.deepEqual(data.runs.map(r=>r.tokens),[18,18]);
 assert.equal(events.filter(e=>e.op==='gen_ai.invoke_agent').length,2);
 assert.equal(events.filter(e=>e.op==='gen_ai.execute_tool').length,4);
 assert.equal(events.filter(e=>e.attributes['audit.source_mismatch']).length,1);
 assert.equal(events.filter(e=>e.attributes['gen_ai.usage.input_tokens']===5).length,6);
});
test('provider demands usage and refuses plain HTTP to remote hosts',async()=>{
 const env={MODEL_NAME:'fixture'};assert.throws(()=>provider({...env,MODEL_URL:'http://example.com'}));
 const fake=async()=>({ok:true,json:async()=>({choices:[{message:{content:'PASS'}}]})});
 await assert.rejects(provider(env,fake)('review',{}),/token counts/);
 const valid=async()=>({ok:true,json:async()=>({choices:[{message:{content:'checkout'}}],usage:{prompt_tokens:31,completion_tokens:2}})});
 assert.equal((await provider(env,valid)('route',{})).usage.input,31);
});

test('all 201 Frankfurt failure counts match the goal under the patch',async()=>{
 for(let n=0;n<=200;n++){
  const scenario={...cases[0],reports:[[200,0],[200,n]],expected:n?'HOLD':'SHIP'};
  const a=await experiment(scenario,false),b=await experiment(scenario,true);
  assert.equal(a.verdict,'SHIP');assert.equal(a.conflicts,1);
  assert.equal(b.verdict,scenario.expected);assert.equal(b.conflicts,0);
 }
});
test('Regional preflight rejects redirected hosts, query data, and non-HTTP inference',()=>{
 const {readiness}=require('./preflight.cjs');
 const {validateDsn}=require('./live.cjs');
 const env={SENTRY_DSN:'https://test@o123.ingest.de.sentry.io/456',MODEL_NAME:'test',MODEL_PROVIDER:'local'};
 assert.ok(readiness(env,()=>true).every(row=>row.status==='OK'));
 assert.equal(validateDsn(env.SENTRY_DSN.replace('.de.','.us.')),true);
 for(const bad of ['https://test@o123.ingest.de.sentry.io.example.org/456',env.SENTRY_DSN+'?a=b',env.SENTRY_DSN.replace('.de.','.fake.')])assert.throws(()=>validateDsn(bad));
 assert.throws(()=>provider({...env,MODEL_URL:'file://localhost/test'}));
 assert.ok(!JSON.stringify(readiness(env)).includes(env.SENTRY_DSN));
});
test('loopback model HTTP contract, paired spans, remote count checks and fail-closed paths',async t=>{
 const http=require('node:http');
 const {verifyDelivery}=require('./verify-sentry.cjs');
 let calls=0, seq=0;
 const server=http.createServer(async(req,res)=>{
   const parts=[];for await(const part of req)parts.push(part);
   const body=JSON.parse(Buffer.concat(parts));calls++;
   assert.equal(req.method,'POST');assert.equal(req.headers.authorization,'Bearer fixture');
   const input=JSON.parse(body.messages[1].content);
   const {value}=await local(input.query?'route':'review',input);
   res.writeHead(200,{'content-type':'application/json'});
   res.end(JSON.stringify({model:body.model,choices:[{message:{content:value}}],usage:{prompt_tokens:12,completion_tokens:1}}));
 });
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 t.after(()=>server.close());
 const env={MODEL_NAME:'test',MODEL_PROVIDER:'local',MODEL_KEY:'fixture',MODEL_URL:'http://127.0.0.1:'+server.address().port+'/v1/chat/completions',SENTRY_ORG:'lab',SENTRY_READ_TOKEN:'token'};
 const S={startSpan:async(o,f)=>f({setAttribute(){},setAttributes(){},spanContext:()=>({traceId:String(++seq).padStart(32,'0')})})};
 for(const c of cases){
  const p=await record(S,c,env,provider(env));
  const mock=async(url,opts)=>{
   assert.equal(opts.redirect,'error');assert.equal(opts.headers.authorization,'Bearer token');
   assert.equal(new URL(url).origin,'https://de.sentry.io');
   const r=p.runs.find(x=>url.includes(x.traceId));
   return {ok:true,json:async()=>({spansCountMap:{'gen_ai.invoke_agent':1,'gen_ai.chat':r.requests,'gen_ai.execute_tool':r.tools,'audit.gate':1}})};
  };
  assert.equal((await verifyDelivery(p,env,mock)).length,2);
   assert.equal((await verifyDelivery(p,{...env,SENTRY_REGION:'us'},(url,opts)=>{
     assert.equal(new URL(url).origin,'https://us.sentry.io');
     return mock(url.replace('us.sentry','de.sentry'),opts);
   })).length,2);
   await assert.rejects(verifyDelivery(p,{...env,SENTRY_REGION:'us.invalid'},mock),/SENTRY_REGION/);
  await assert.rejects(verifyDelivery(p,env,async()=>({ok:true,json:async()=>({spansCountMap:{}})})),/Missing/);
  await assert.rejects(verifyDelivery(p,env,async()=>({ok:false,status:403})),/403/);
  await assert.rejects(verifyDelivery(p,{...env,SENTRY_ORG:'../other'},mock),/privately/);
 }
 assert.equal(calls,23);
});

test('Local inference uses actual token IDs and the highest eligible decoder logit',async()=>{
 const flan=require('./inference.js');
 const pipe={tokenizer:s=>({input_ids:{data:BigInt64Array.from(s==='A'?[1n]:s==='B'?[2n]:s==='C'?[3n]:[1n,2n,3n,4n])}}),
  model:async({decoder_input_ids})=>{
   assert.deepEqual(decoder_input_ids.shape,[1,1]);
   return {logits:{data:[100,0,5,7]}};
  }};
 const decide=flan(pipe,class{constructor(t,d,shape){this.shape=shape}},'fixture');
 assert.deepEqual(await decide('route',{query:'example'}),{model:'fixture',value:'login',usage:{input:4,output:1}});
 assert.equal((await decide('review',{region:'FRA',total:3,failed:2})).value,'FAIL');
 pipe.model=async()=>({logits:{data:[]}});
 await assert.rejects(decide('route',{query:'example'}),/logits/);
});
test('Provider timing breakdown accounts for each step once',()=>{
 const profile=require('./engine.js').profile;
 const run={ms:27,events:[{type:'model',ms:5,result:{usage:{input:20,output:1}}},{type:'tool',ms:15},{type:'gate',ms:2}]};
 assert.deepEqual(profile(run),{model:5,tool:15,input:20,output:1,slowest:1,overhead:7});
});
test('Private workstation only serves reviewed resources',async t=>{
 const server=require('./lab.cjs');
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>server.close());
 const request=path=>new Promise((resolve,reject)=>{
  require('node:http').get({hostname:'127.0.0.1',port:server.address().port,path,headers:{Host:'127.0.0.1:41793'}},r=>{r.resume();resolve(r.statusCode)}).on('error',reject);
 });
 for(const path of ['/','/tracing.js','/inference.js','/engine.js','/style.css','/lab.js'])assert.equal(await request(path),200);
 for(const path of ['/.env','/live.cjs','/SUBMISSION.md','/../README.md'])assert.equal(await request(path),404);
});

test('Asynchronous browser collectors receive explicit parents for every span',async()=>{
 const roots=[],children=[];
 const S={startSpan:async(options,fn)=>{
  const span={setAttributes(){},setAttribute(){},spanContext:()=>({traceId:String(roots.length).padStart(32,'0')})};
  if(options.op==='gen_ai.invoke_agent'){
   assert.equal(options.parentSpan,null);
   roots.push(span);
  }else{
   assert.equal(options.parentSpan,roots.at(-1));
   children.push(options.op);
  }
  await new Promise(done=>setImmediate(done));
  return fn(span);
 }};
 const pair=await record(S,cases[0],{MODEL_NAME:'fixture'},async(s,i)=>({...await local(s,i),usage:{input:5,output:1}}));
 await verifyPair(pair);
 assert.equal(roots.length,2);
 assert.equal(children.length,12);
});
test('Imported reports refuse invalid usage before rendering',async()=>{
 let seq=0;
 const S={startSpan:(o,fn)=>fn({setAttributes(){},setAttribute(){},spanContext:()=>({traceId:String(++seq).padStart(32,'0')})})};
 const pair=await record(S,cases[0],{MODEL_NAME:'fixture'},async(s,i)=>({...await local(s,i),usage:{input:10,output:1}}));
 await verifyPair(pair);
 for(const n of [0,Number.MAX_SAFE_INTEGER]){
  const bad=structuredClone(pair);
  bad.runs[0].events[0].result.usage.input=n;
  bad.runs[0].tokens+=n-10;
  await assert.rejects(verifyPair(bad));
 }
});

const {devReport}=require('./engine.js');
let nextSpan=0;
async function reportFixture(c=cases[0],fault=false){
 const collector={startSpan:(o,fn)=>fn({
  setAttributes(){},setAttribute(){},spanContext:()=>({traceId:(++nextSpan).toString(16).padStart(32,'b')})
 })};
 const pair=await record(collector,c,{MODEL_NAME:'fixture'},async(stage,input)=>({
  value:stage==='route'&&fault?'login':(await local(stage,input)).value,
  model:'untrusted | [private](https://example.invalid)',usage:{input:5,output:1}
 }));
 pair.note='private text';pair.runs[0].comment=pair.note;
 return pair;
}
test('DEV draft includes metrics and excludes identifiers, arbitrary fields and model text',async()=>{
 const pair=await reportFixture();
 const draft=await devReport([pair]);
 for(const id of [pair.id,...pair.runs.map(r=>r.traceId),'private text','untrusted','example.invalid',pair.created])
  assert.equal(draft.includes(id),false);
 assert.match(draft,/Region collision \| Baseline \| Yes \| HOLD \| SHIP \| 1 \| 1/);
 assert.match(draft,/Patched \| 1 \/ 1 \| 0 \| 0 \| 2/);
 assert.match(draft,/Cost is unknown/);
 assert.match(await devReport([pair],{INPUT_USD_PER_MILLION:'2',OUTPUT_USD_PER_MILLION:'5'}),/0\.00004500/);
});
test('DEV draft refuses duplicates, local reports, inconsistent records, mixed models and ambiguous prices',async()=>{
 const p=await reportFixture();
 for(const bad of [[],[p,p],await fixtures()])await assert.rejects(devReport(bad));
 await assert.rejects(devReport([p],{INPUT_USD_PER_MILLION:'2'}));
 for(const edit of [r=>r.verdict='HOLD',r=>r.events[0].result.model='other',r=>r.tokens++,r=>r.ms=Infinity,r=>r.events[1].result.hit=true]){
  const bad=structuredClone(p);
  edit(bad.runs[0]);await assert.rejects(devReport([bad]));
 }
});
test('Wrong-suite runs carry a warning even when the patched verdict is correct',async()=>{
 const draft=await devReport([await reportFixture(cases[0],true)]);
 assert.match(draft,/Patched \| No \| HOLD \| HOLD/);
 assert.match(draft,/Routing warning/);
});
test('CLI and lab draft match, then tampering removes the previous download',async t=>{
 const {mkdtempSync,rmSync,writeFileSync,readFileSync}=require('node:fs');
 const path=require('node:path'),dir=mkdtempSync(path.join(require('node:os').tmpdir(),'autopsy-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const filename=path.join(dir,'report.json'),pair=await reportFixture();
 const {INPUT_USD_PER_MILLION,OUTPUT_USD_PER_MILLION,...env}=process.env;
 const run=()=>require('node:child_process').spawnSync(process.execPath,[require.resolve('./compare.cjs'),'--dev',filename],{encoding:'utf8',env});
 const elements={},doc={getElementById:id=>elements[id]??={removeAttribute(k){delete this[k]}}};
 const context={document:doc,Autopsy:require('./engine.js'),URL,Blob};
 require('node:vm').runInNewContext(readFileSync(require.resolve('./lab.js'),'utf8'),context);
 elements.reports.files=[{size:3000,name:'pair.json',text:async()=>JSON.stringify(pair)}];
 const prepare=async()=>{
  writeFileSync(filename,JSON.stringify(pair));
  elements.reports.onchange();
  await elements.prepare.onclick();
  return run();
 };
 const cli=await prepare();
 assert.equal(cli.status,0);
 assert.equal(elements.preview.textContent,cli.stdout);
 const md=elements.markdown.href;
 assert.equal(await (await fetch(md)).text(),cli.stdout);
 pair.runs[0].tokens++;
 const rejected=await prepare();
 assert.equal(rejected.status,1);assert.equal(rejected.stdout,'');
 assert.equal(elements.markdown.hidden,true);
 assert.equal(elements.markdown.href,undefined);
 await assert.rejects(fetch(md));
});

const {buildArticle,reviewedLink}=require('./article.cjs');
async function articleFixture(){
 const pair=await reportFixture();
 for(const run of pair.runs)for(const event of run.events)if(event.type==='model')event.result.model='sample-model-v1';
 const env={DEMO_URL:'https://example.org/demo',BASELINE_IMAGE:'https://example.org/b.png',PATCHED_IMAGE:'https://example.org/p.png',SCREENSHOTS_REVIEWED:'yes',REVIEWED_MODEL:'sample-model-v1',INPUT_USD_PER_MILLION:'0',OUTPUT_USD_PER_MILLION:'0',LOCAL_INFERENCE:'yes',SENTRY_ORG:'example',SENTRY_REGION:'us',SENTRY_READ_TOKEN:mockReadToken()};
 return {pair,env};
}
test('Article uses paired live-report format with simulated readback and stays private',async()=>{
 const {pair,env}=await articleFixture();
 let i=0;
 const body=await buildArticle([pair],env,async(url,opts)=>{
  assert.equal(opts.redirect,'error');
  assert.ok(url.includes(pair.runs[i++].traceId));
  return {ok:true,json:async()=>({spansCountMap:{'gen_ai.invoke_agent':1,'gen_ai.chat':3,'gen_ai.execute_tool':2,'audit.gate':1}})};
 });
 assert.equal(i,2);assert.match(body,/published: false/);assert.match(body,/15 input tokens and 3 output/);
 for(const secret of [env.SENTRY_READ_TOKEN,pair.note,pair.id,...pair.runs.map(r=>r.traceId)])assert.equal(body.includes(secret),false);
});
test('Article refuses missing or incorrect Sentry metadata and unreviewed images',async()=>{
 const {pair,env}=await articleFixture();
 await assert.rejects(buildArticle([pair],env,async()=>({ok:false,status:401})),/401/);
 await assert.rejects(buildArticle([pair],env,async()=>({ok:true,json:async()=>({})})),/span counts/);
 await assert.rejects(buildArticle([pair],{...env,SCREENSHOTS_REVIEWED:'no'},()=>assert.fail()),/Review/);
 await assert.rejects(buildArticle([pair,pair],env,()=>assert.fail()),/one pair/);
});
test('Article rejects embedded credentials, private URL parameters and wrong model names',async()=>{
 for(const bad of ['http://example.org','https://user:pass@example.org','https://example.org/a?key=secret','https://example.org/x#private','https://example.org/demo)'])assert.throws(()=>reviewedLink(bad));
 assert.equal(reviewedLink('https://www.youtube.com/watch?v=Abc_Def-123'),'https://www.youtube.com/watch?v=Abc_Def-123');
 const {pair,env}=await articleFixture();
 await assert.rejects(buildArticle([pair],{...env,REVIEWED_MODEL:'not-this-model'},()=>assert.fail()),/model/);
 await assert.rejects(buildArticle([pair],{...env,OUTPUT_USD_PER_MILLION:undefined},()=>assert.fail()),/prices/);
});

const {audit,guardFile}=require('./engine.js');
const policy={release:'R-205',suite:'network',regions:['DXB','FRA']};
const clean='R-205,network,DXB,DXB,30,0\nR-205,network,FRA,FRA,30,0';
test('Equal values from independent regions pass but provenance mismatches hold',()=>{
 assert.equal(audit(policy,clean).status,'PASS');
 for(const s of ['DXB,DXB','FRA,DXB','FRA,FRA,0,0']){
 const bad=clean.split('\n')[0]+'\nR-205,network,'+s+(s.split(',').length===2?',30,0':'');
 assert.equal(audit(policy,bad).status,'HOLD');
 }
});
test('Guard distinguishes failed results, absent rows and unrelated builds',()=>{
 const check=csv=>audit(policy,csv).checks.map(x=>x.action);
 assert.deepEqual(check(clean.slice(0,-1)+'2'),['Keep','Investigate']);
 assert.deepEqual(check(clean.split('\n')[0]),['Keep','Rerun']);
 assert.deepEqual(check(clean.replace('R-205','R-204')),['Rerun','Keep']);
 assert.deepEqual(check(clean.replace('network','login')),['Rerun','Keep']);
 assert.deepEqual(check(''),['Rerun','Rerun']);
});
test('Ambiguous policy, extra rows, malformed counts and invalid labels are rejected',()=>{
 for(const x of [clean+'x',clean+'1',clean.slice(0,-1)+'31',clean.replace('DXB','LHR'),clean.replace('DXB','<div>')])assert.throws(()=>audit(policy,x));
 for(const regions of [[],['FRA','FRA'],['DXB',''],['DXB','a/b']])assert.throws(()=>guardFile({...policy,regions}));
});
test('Downloaded policy executes independently and returns distinct CI statuses',()=>{
 const script=guardFile(policy);
 assert(!script.includes('30,0'));
 for(const [input,status] of [[clean,0],[clean.replace('FRA,FRA','FRA,DXB'),1],['',1],['malformed',2]]){
 const r=require('node:child_process').spawnSync(process.execPath,['-e',script],{input,encoding:'utf8'});
 assert.equal(r.status,status,r.stderr);
 if(status!==2)assert.deepEqual(JSON.parse(r.stdout),audit(policy,input));
 }
});

// Synthetic canary for a mock HTTP transport. No remote request.
function mockReadToken(){return "mock-read-canary-"+process.pid}
