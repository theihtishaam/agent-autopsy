'use strict';
// Read-only server verification. Never ship a Sentry token with the demo.
const fs = require('node:fs');
const {verifyPair} = require('./engine.js');
async function verifyDelivery(pair,env=process.env,request=fetch){
  if(pair?.source!=='provider')throw Error('Only provider runs have remote traces.');
  await verifyPair(pair);
  const org=env.SENTRY_ORG, token=env.SENTRY_READ_TOKEN;
  if(!token||!org||!/^[a-z0-9][a-z0-9-]{0,79}$/i.test(org))throw Error('Set SENTRY_ORG and SENTRY_READ_TOKEN privately.');
  const region=env.SENTRY_REGION||'de';
  if(!['us','de'].includes(region))throw Error('Set SENTRY_REGION to us or de.');
  const rows=[];
  for(const r of pair.runs){
    const url='https://'+region+'.sentry.io/api/0/organizations/'+org+'/trace-meta/'+r.traceId+'/?statsPeriod=14d';
    const res=await request(url,{redirect:'error',signal:AbortSignal.timeout(12000),headers:{authorization:'Bearer '+token}});
    if(!res.ok)throw Error('Sentry returned HTTP '+res.status);
    const counts=(await res.json()).spansCountMap;
    const expected={'gen_ai.invoke_agent':1,'gen_ai.chat':r.requests,'gen_ai.execute_tool':r.tools,'audit.gate':1};
    for(const [op,n] of Object.entries(expected)){
      if(counts?.[op]!==n)throw Error('Missing or inconsistent span counts for '+op+'. Allow for ingestion delay and inspect the trace.');
    }
    rows.push({case:pair.caseId,variant:r.patched?'patched':'baseline',...expected});
  }
  return rows;
}
async function main(args){
  if(!args.length)throw Error('Pass one or more private provider run files.');
  const used=new Set();
  for(const name of args){
    if(!name.endsWith('.json')||fs.statSync(name).size>500000)throw Error('Invalid report file.');
    const pair=JSON.parse(fs.readFileSync(name,'utf8'));
    for(const r of pair.runs){
      const id=r.traceId?.toLowerCase();
      if(used.has(id))throw Error('Duplicate trace.');
      used.add(id);
    }
    console.table(await verifyDelivery(pair));
  }
  console.log('Span counts match. Review token values, regions and verdicts in Sentry and capture the screenshots separately.');
}
module.exports={verifyDelivery};
if(require.main===module)main(process.argv.slice(2)).catch(e=>{
 console.error(/^(Sentry returned|Missing or|Pass one|Set SENTRY_|Only provider|Duplicate trace)/.test(e.message)?e.message:'Check connection, report and private configuration.');
 process.exitCode=1;
});
