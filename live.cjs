'use strict';
// Optional network path. Only fixed, synthetic release reports enter model prompts.
const {cases,experiment}=require('./engine.js');
const fs=require('node:fs');
const {record,validateDsn}=require('./tracing.js');
function provider(env,request=fetch){
 const url=new URL(env.MODEL_URL||'http://127.0.0.1:11434/v1/chat/completions');
 if(!['https:','http:'].includes(url.protocol)||(!['127.0.0.1','localhost','[::1]'].includes(url.hostname)&&url.protocol!=='https:'))throw Error('Use HTTPS for remote inference.');
 if(url.username||url.password||url.search||url.hash||!env.MODEL_NAME)throw Error('Configure MODEL_URL and MODEL_NAME.');
 const headers={'content-type':'application/json'};
 if(env.MODEL_KEY)headers.authorization='Bearer '+env.MODEL_KEY;
 return async (stage,data)=>{
  const instruction=stage==='route'?'Select a test suite for this request. Respond only with network, checkout or login.':'Evaluate the failure count. Respond with FAIL if failed is greater than zero, otherwise PASS. Return just one word.';
  const response=await request(url,{method:'POST',headers,redirect:'error',signal:AbortSignal.timeout(60000),
   body:JSON.stringify({model:env.MODEL_NAME,messages:[{role:'system',content:instruction},{role:'user',content:JSON.stringify(data)}]})});
  if(!response.ok)throw Error('Model endpoint failed with HTTP '+response.status);
  const result=await response.json();
  const input=result.usage?.prompt_tokens,output=result.usage?.completion_tokens;
  if(![input,output].every(n=>Number.isSafeInteger(n)&&n>0))throw Error('Provider did not report input/output token counts.');
  const raw=result.choices?.[0]?.message?.content?.trim()||'';
  const value=stage==='route'?raw.toLowerCase():raw.toUpperCase();
  const allowed=stage==='route'?['network','checkout','login']:['PASS','FAIL'];
  if(!allowed.includes(value))throw Error('Model returned an invalid classification.');
  return {model:result.model||env.MODEL_NAME,value,usage:{input,output}};
 };
}
async function main(){
 const env=process.env,selected=cases.filter(x=>x.id===process.argv[2]||process.argv[2]==='all');
 if(!selected.length||!env.SENTRY_DSN||!env.MODEL_PROVIDER)throw Error('Expected a case ID, SENTRY_DSN, MODEL_PROVIDER and MODEL_NAME. See README.');
 validateDsn(env.SENTRY_DSN);
 const decide=provider(env);
 const S=require('@sentry/node');
 S.init({dsn:env.SENTRY_DSN,environment:'hackathon',tracesSampleRate:1,sendDefaultPii:false,defaultIntegrations:false,sendClientReports:false,beforeSend:()=>null});
 try{
  for(const c of selected){
  const report=await record(S,c,env,decide);
  await require('./engine.js').verifyPair(report);
  const path=require('node:path');
  const dir=path.join(require('node:os').homedir(),'.agent-autopsy','runs');
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const file=path.join(dir,'run-'+c.id+'-'+report.id+'.json');
  fs.writeFileSync(file,JSON.stringify(report,null,2),{flag:'wx',mode:0o600});
  console.table(report.runs.map(({traceId,patched,ms,tokens,verdict,correct})=>({traceId,patched,ms,tokens,verdict,correct})));
  console.log('Open '+file+' in Import run. Confirm both trace IDs in Sentry before making any delivery claim.');
  }
 }finally{if(!await S.close(12000))throw Error('Trace queue did not finish. Check the Sentry dashboard.')}
}
module.exports={provider,record,validateDsn};
if(require.main===module)main().catch(e=>{console.error('Experiment stopped.',/^(Expected|Use a Sentry|Provider did|Model |Trace queue|Use HTTPS|Configure MODEL)/.test(e.message)?e.message:'Check local dependencies and configuration.');process.exitCode=1});
