'use strict';
// This command has no publishing client. Read back trace counts before producing a draft.
const {readFileSync,statSync}=require('node:fs');
const {devReport,profile}=require('./engine');
const {verifyDelivery}=require('./verify-sentry.cjs');
function reviewedLink(raw){
 const u=new URL(raw);
 if(u.protocol!=='https:'||u.username||u.password||u.hash||u.port||
    /[^\w./-]/.test(u.pathname)||!u.hostname.includes('.')||
    (u.search&&!(u.hostname==='www.youtube.com'&&u.pathname==='/watch'&&/^\?v=[\w-]{11}$/.test(u.search))))
    throw Error('Use an HTTPS link without private query parameters');
 return u.href;
}
async function buildArticle(pairs,env,request){
 if(!Array.isArray(pairs)||!pairs.length||pairs.length>4||new Set(pairs.map(p=>p.caseId)).size!==pairs.length)
  throw Error('Use one pair for each included experiment');
 const pair=pairs.find(p=>p.caseId==='region');
 if(!pair)throw Error('Include the region experiment');
 const table=await devReport(pairs,env);
 const model=pair.runs[0].events[0].result.model;
 if(!/^[a-z0-9][a-z0-9./_:-]{0,90}$/i.test(env.REVIEWED_MODEL||'')||env.REVIEWED_MODEL!==model)
  throw Error('Check the reported model name and version');
 const demo=reviewedLink(env.DEMO_URL),before=reviewedLink(env.BASELINE_IMAGE),after=reviewedLink(env.PATCHED_IMAGE);
 if(new Set([demo,before,after]).size!==3)throw Error('Use distinct demo and screenshot links');
 if(env.SCREENSHOTS_REVIEWED!=='yes')throw Error('Review the redacted screenshots first');
 const [a,b]=pair.runs;
 if(a.events[0].result.value!=='network'||b.events[0].result.value!=='network'||a.verdict!=='SHIP'||b.verdict!=='HOLD'||a.conflicts!==1||b.conflicts)
  throw Error('Observed outcome differs from this article. Write up the actual outcome instead.');
 if(env.INPUT_USD_PER_MILLION===undefined||env.OUTPUT_USD_PER_MILLION===undefined)
  throw Error('Supply both token rates, including explicit zero for local inference');
 const offline=Number(env.INPUT_USD_PER_MILLION)===0&&Number(env.OUTPUT_USD_PER_MILLION)===0&&env.LOCAL_INFERENCE==='yes';
 const price=offline?'I ran inference locally. There was no per-token API charge.':('[Pricing basis]('+reviewedLink(env.PRICING_URL)+')');
 for(const p of pairs)await verifyDelivery(p,env,request);
 const detail=r=>{
  const m=profile(r);
  return r.ms.toFixed(1)+' ms, '+m.input+' input tokens and '+m.output+' output tokens';
 };
 const duplicate=pairs.find(p=>p.caseId==='repeat');
 const lines=[
  '---','title: The green check that belonged to another region','published: false','tags: devchallenge, sentrychallenge','---','',
  '*This is a submission for the [Sentry Agent Tracing Challenge](https://dev.to/challenges/sentry-2026-12-02).*','',
  '## What I Built','',
  'Frankfurt failed 31 of 200 tests. My release agent said **SHIP**. The green check came from Dubai.','',
  'Agent Autopsy is a release rehearsal. I planted a cache fault in a synthetic build and compared the same model with two evidence policies. Neither one can deploy software. I used **'+env.REVIEWED_MODEL+'** for suite selection and report review.','',
  '## Demo','', '[See the release experiment]('+demo+'). Choose Region collision and inspect the second report read. Compare its requested region with its source. Then switch to the patched read.','',
  'Choose **Check my reports** and **Try 4 regions** to turn this finding into a build check. The example separates a wrong-source rerun from a genuine test failure and keeps two independent reports. The downloadable Node check contains the expected policy only. It relies on trusted input and cannot deploy code.','',
  '## How I Traced My Agent with Sentry','',
  'I used a separate agent root for each policy and grouped each pair by conversation. The model spans carry token counts and decisions. The report tool records the key, cache hit, source region, sample size and failures. The last span records the gate decision. I checked the agent, model, tool and gate span counts against Sentry for every row below.','',
  '## What the Traces Showed','',
  'The baseline ran in '+detail(a)+'. On the second read the requested region was FRA but the cache returned DXB. The first report had zero failures. The cache key contained the build and suite, so the agent never read the failing report.','',
  '![Baseline report read for Frankfurt returning Dubai evidence]('+before+')','',
  'I added the region to the key and checked the source and sample size before accepting a result. The gate also rejects a positive failure count even if the model says PASS. The repaired run took '+detail(b)+'. It read twice and returned **HOLD**.','',
  '![Repaired report read returning the Frankfurt failures]('+after+')','',price,'',table,
  'These are single paired observations per case. Timing includes local orchestration and can vary between runs.',''
 ];
 if(duplicate){
  const [x,y]=duplicate.runs;
  lines.push('## Bonus','', 'The duplicate case makes the opposite tradeoff. Three identical requests can share one assessment. Model calls changed from '+x.requests+' to '+y.requests+' and the total token count changed from '+x.tokens+' to '+y.tokens+'. A valid cache key needs every field that can change the answer.','');
 }
 lines.push('I used AI assistance to implement, test and edit this project. All regional reports are synthetic.','');
 return lines.join('\n');
}
module.exports={buildArticle,reviewedLink};
if(require.main===module)(async()=>{
 const pairs=process.argv.slice(2).map(file=>{
  if(!file.endsWith('.json')||statSync(file).size>500000)throw Error();
  return JSON.parse(readFileSync(file,'utf8'));
 });
 process.stdout.write(await buildArticle(pairs,process.env));
})().catch(()=>{console.error('Draft withheld. Check the model, four experiment inputs, outcomes, prices, reviewed links and Sentry readback. No content was published.');process.exitCode=1});

