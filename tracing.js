(function(root){
'use strict';
const engine=typeof module==='object'?require('./engine.js'):root.Autopsy;
async function record(S,c,env,decide){
 const id=crypto.randomUUID(), agent='Release reviewer',runs=[];
 const providerName=env.MODEL_PROVIDER||'ollama';
 for(const patched of [false,true]){
  const variant=patched?'patched':'baseline';
  const attrs={'gen_ai.agent.name':agent,'gen_ai.conversation.id':id,'audit.case':c.id,'audit.variant':variant};
  let rootSpan;
  const span=async (e,fn)=>{
   const op={model:'chat',tool:'execute_tool',gate:'gate'}[e.type];
   const extra=e.type==='model'?{'gen_ai.request.model':env.MODEL_NAME,'gen_ai.provider.name':providerName}:e.type==='tool'?{'gen_ai.tool.name':e.name}:{};
   const options=op==='gate'?{op:'audit.gate',name:e.name}:{op:'gen_ai.'+op,name:op+' '+(e.type==='model'?env.MODEL_NAME:e.name),attributes:{...attrs,...extra,'gen_ai.operation.name':op}};
   return S.startSpan({...options,parentSpan:rootSpan},async child=>{
    const result=await fn(child);
    if(e.type==='model')child.setAttributes({'gen_ai.response.model':result.model,'gen_ai.usage.input_tokens':result.usage.input,'gen_ai.usage.output_tokens':result.usage.output,'audit.decision':result.value});
    if(e.type==='tool')child.setAttributes({'audit.failed':result.failed,'audit.cache_key':e.request.key});
    if(e.type==='gate')child.setAttribute('audit.verdict',result);
    return result;
   });
  };
  const trace=()=>S.startSpan({name:'invoke_agent '+agent,op:'gen_ai.invoke_agent',parentSpan:null,attributes:{...attrs,'gen_ai.operation.name':'invoke_agent'}},async parent=>{
   rootSpan=parent;
   const r=await engine.experiment(c,patched,{span,decide});
   parent.setAttributes({'audit.expected':c.expected,'audit.correct':r.correct,'audit.conflicts':r.conflicts,'audit.reads':r.reads,'audit.expected_suite':c.area,'audit.selected_suite':r.events[0].result.value,'audit.wrong_suite':c.area!==r.events[0].result.value,'audit.verdict':r.verdict});
   r.traceId=parent.spanContext().traceId;return r;
  });
  const run=await (typeof S.startNewTrace==='function'?S.startNewTrace(trace):trace());
  runs.push(run);
 }
 return {version:1,source:'provider',caseId:c.id,created:new Date().toISOString(),id,runs};
}
function validateDsn(value){
 const dsn=new URL(value);
 if(!/^o\d+\.ingest\.(de|eu|us)\.sentry\.io$/.test(dsn.hostname)||dsn.protocol!=='https:'||dsn.password||dsn.search||dsn.hash||dsn.port||!dsn.username||!/^\/\d+$/.test(dsn.pathname))throw Error('Use a Sentry US or EU project DSN.');
 return true;
}

if(typeof module==='object')module.exports={record,validateDsn};
else root.AgentTraces={record,validateDsn};
})(globalThis);
