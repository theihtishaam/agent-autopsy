'use strict';
const Study=(()=>{
 const counts=[0,1,2,10,31,100,199,200],modes=['original','reversed','rule'],model='Xenova/flan-t5-small',sdk='11.29.0';
 async function load(progress){
  progress('Opening the local trace collector…');
  if(!window.Sentry)await new Promise((ok,no)=>{const s=document.createElement('script');s.src='https://browser.sentry-cdn.com/'+sdk+'/bundle.tracing.min.js';s.onload=ok;s.onerror=()=>no(Error('Sentry SDK unavailable'));document.head.append(s)});
  progress('Loading the model on this device…');
  const {pipeline,env,Tensor}=await import('https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2/dist/transformers.min.js');
  env.allowLocalModels=false;env.backends.onnx.wasm.numThreads=1;
  const pipe=await pipeline('text2text-generation',model,{quantized:true});
  return [measureDecision(pipe,Tensor,model),measureDecision(pipe,Tensor,model,true)]
 }
 let ready;
 function verify(run){
  const x=run.spans, reduced=run.mode==='rule',models=x.filter(y=>y.op==='gen_ai.chat'),reads=x.filter(y=>y.op==='gen_ai.execute_tool');
  if(!modes.includes(run.mode)||!counts.includes(run.failed)||models.length!==(reduced?1:3)||reads.length!==2||x.length!==models.length+3||x.at(-1).op!=='audit.gate'||models[0].choice!=='network')throw Error('Unexpected agent path');
  if(reads.some((r,i)=>r.source!==['DXB','FRA'][i]||r.requested!==r.source||r.total!==200||r.failed!==(i?run.failed:0)))throw Error('Invalid report source or count');
  const expected=run.failed||models.some(m=>m.choice==='FAIL')?'HOLD':'SHIP';
  if(expected!==run.verdict||x.at(-1).choice!==expected)throw Error('Decision inconsistent with evidence');
  if(models.some(m=>!Number.isInteger(m.input)||m.input<1||m.output!==1)||models.reduce((s,y)=>s+y.input+y.output,0)!==run.tokens)throw Error('Missing token usage');
  if(!reduced){
    for(const [j,m] of models.slice(1).entries()){
     const options=j===1&&run.mode==='reversed'?['FAIL','PASS']:['PASS','FAIL'];
     if(!['A','B'].includes(m.letter)||m.choice!==options[m.letter==='A'?0:1])throw Error('Incorrect option mapping');
    }
  }
  return true;
 }
 function summarize(runs){
  if(runs.length!==24)throw Error('Incomplete experiment');
  const lookup=(f,m)=>runs.find(r=>r.failed===f&&r.mode===m);
  const rows=counts.map(f=>modes.map(m=>lookup(f,m)));
  for(let row of rows)for(const run of row)verify(run);
  const sorted=ms=>{const v=[...ms].sort((a,b)=>a-b);return +((v[3]+v[4])/2).toFixed(2)};
  return {rows,flips:rows.filter(([a,b])=>a.spans[4].choice!==b.spans[4].choice).length,stats:modes.map((mode,i)=>{
   const arm=rows.map(r=>r[i]);return {mode,tokens:arm.reduce((n,r)=>n+r.tokens,0),calls:arm.reduce((n,r)=>n+r.spans.filter(s=>s.op==='gen_ai.chat').length,0),median:sorted(arm.map(r=>r.ms)),correct:arm.filter(r=>r.verdict===(r.failed?'HOLD':'SHIP')).length,unsafe:arm.filter(r=>r.failed&&r.verdict==='SHIP').length}
  })};
 }
 async function collect(progress,signal){
  const check=()=>{if(signal?.aborted)throw Error('Cancelled')};
  let decisions;
  try{decisions=await(ready??=load(progress))}catch(e){ready=null;throw e}
  check();
  progress('Warming up inference…');
  await Autopsy.experiment(Autopsy.cases[0],true,{decide:decisions[0]});
  const S=window.Sentry,receipts=[],runs=[];
  const items=[];
  // Local-only Sentry transport. A syntactically valid dummy DSN enables sampling.
  // No envelope ever goes over the network. Only our allowlisted fields are exported.
  const client=S.init({dsn:'https://0123456789abcdef0123456789abcdef@o1.ingest.us.sentry.io/1',tracesSampleRate:1,defaultIntegrations:false,sendDefaultPii:false,sendClientReports:false,
   transport:()=>({send:async envelope=>{
    for(const [head,body] of envelope[1])if(head.type==='span')items.push(...body.items);
    return {statusCode:200}},flush:async()=>true})});
  function normalize(item){
    const a=item.attributes||{},read=k=>a[k]?.value??a[k];
    return {id:item.span_id,trace:item.trace_id,parent:item.parent_span_id,op:read('sentry.op')||read('sentry.operation')||(read('gen_ai.operation.name')?'gen_ai.'+read('gen_ai.operation.name'):item.name==='Release gate'?'audit.gate':'unknown'),name:item.name,input:read('gen_ai.usage.input_tokens'),output:read('gen_ai.usage.output_tokens'),choice:read('audit.decision'),letter:read('audit.option'),failed:read('audit.failed'),source:read('audit.source'),requested:read('audit.region'),total:read('audit.sample_size'),start:item.start_timestamp,finish:item.end_timestamp};
  }
  try{
   for(let j=0;j<counts.length;j++){
    const failed=counts[j], c={...Autopsy.cases[0],reports:[[200,0],[200,failed]],expected:failed?'HOLD':'SHIP'},group=crypto.randomUUID();
    for(let k=0;k<modes.length;k++){
     check();
     const mode=modes[(j+k)%3],spans=[];
     progress('Run '+(runs.length+1)+' of 24 · '+failed+' failures · '+mode);
     const attrs={'gen_ai.agent.name':'Release reviewer','audit.variant':mode,'audit.case':'option-order','gen_ai.conversation.id':group};
     let rootId,traceId;
     const result=await S.startNewTrace(()=>S.startSpan({op:'gen_ai.invoke_agent',name:'invoke_agent Release reviewer',parentSpan:null,attributes:{...attrs,'gen_ai.operation.name':'invoke_agent'}},async root=>{
      rootId=root.spanContext().spanId;traceId=root.spanContext().traceId;
      const decide=(stage,data)=>decisions[Number(stage==='review'&&data.region==='FRA'&&mode==='reversed')](stage,data);
      const span=async(e,call)=>{
       const kind={model:'chat',tool:'execute_tool',gate:'gate'}[e.type],op=kind==='gate'?'audit.gate':'gen_ai.'+kind;
       const extra=kind==='chat'?{'gen_ai.request.model':model,'gen_ai.provider.name':'transformers.js'}:kind==='execute_tool'?{'gen_ai.tool.name':'read_report'}:{};
       return S.startSpan({op,name:e.name,parentSpan:root,attributes:{...attrs,...extra,...(kind==='gate'?{}:{'gen_ai.operation.name':kind})}},async child=>{
        const a=await call(child),r={op,name:e.name};
        if(kind==='chat'){
         child.setAttributes({'gen_ai.response.model':model,'gen_ai.usage.input_tokens':a.usage.input,'gen_ai.usage.output_tokens':a.usage.output,'audit.decision':a.value,'audit.option':a.letter});
         Object.assign(r,{choice:a.value,letter:a.letter,scores:a.logits,input:a.usage.input,output:a.usage.output});
        }else if(kind==='execute_tool'){
         child.setAttributes({'audit.failed':a.failed,'audit.cache_key':e.request.key});
         Object.assign(r,{requested:e.request.region,source:a.source,total:a.total,failed:a.failed,key:e.request.key});
        }else{child.setAttribute('audit.decision',a);r.choice=a}
        spans.push(r);return a;
       })
      };
      const ans=await Autopsy.experiment(c,true,{span,decide,routeOnly:mode==='rule'});
      root.setAttributes({'audit.correct':ans.correct,'audit.verdict':ans.verdict});return ans;
     }));
     const row={failed,mode,order:k+1,ms:+result.ms.toFixed(3),tokens:result.tokens,verdict:result.verdict,spans:spans.map((e,i)=>({...e,ms:+result.events[i].ms.toFixed(3)}))};
     verify(row);
     await client.flush(3000);
     if(!items.some(it=>it.trace_id===traceId)){await new Promise(resolve=>setTimeout(resolve,100));await client.flush(2000)}
     const trace=items.filter(it=>it.trace_id===traceId).map(normalize),root=trace.find(it=>it.id===rootId),children=trace.filter(it=>it.parent===rootId);
     if(!root||root.op!=='gen_ai.invoke_agent'||children.length!==spans.length||trace.length!==spans.length+1||new Set(trace.map(s=>s.id)).size!==trace.length)throw Error('Root mismatch '+JSON.stringify([trace.length,root?.op,children.length,spans.length,trace.map(s=>[s.op,s.name])]));
     const ordered=children.slice().sort((a,b)=>a.start-b.start||a.finish-b.finish);
     const fields=['op','input','output','choice','letter','failed','source','requested','total'];
     for(let i=0;i<spans.length;i++){
       const seen=ordered[i],want=spans[i];
       for(const f of fields)if(seen[f]!==want[f])throw Error('SDK mismatch at '+i+' '+f+' '+JSON.stringify([seen[f],want[f],seen.op,seen.name,Object.keys(items[0]?.attributes||{})]));
       if(!Number.isFinite(seen.finish-seen.start)||seen.finish<seen.start)throw Error('Invalid time');
     }
     receipts.push(traceId);
     runs.push(row);
    }
   }
   if(new Set(receipts).size!==24)throw Error('Incomplete SDK capture');
   summarize(runs);return {version:1,model,quantized:true,transformers:'2.17.2',sdk,capture:'Sentry SDK with local transport',verifiedTransactions:24,runs};
  }finally{await client.close(3000)}
 }
 return {collect,verify,summarize,counts,modes}
})();
if(typeof module==='object')module.exports=Study;

