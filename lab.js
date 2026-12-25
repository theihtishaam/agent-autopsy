const el=id=>document.getElementById(id), log=s=>el('log').textContent+=s+'\n';
const modelName='Xenova/flan-t5-small';
let decide, destination, phase='initialization';
async function load(){
 const {pipeline,env,Tensor}=await import('https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2/dist/transformers.min.js');
 env.allowLocalModels=false;
 env.backends.onnx.wasm.numThreads=1;
 log('Loading quantized model weights…');
 const pipe=await pipeline('text2text-generation',modelName,{quantized:true});
 return flanDecision(pipe,Tensor,modelName);
}
el('warm').onclick=async()=>{
 el('reports').disabled=true;el('prepare').disabled=true;
 el('warm').disabled=true;el('log').textContent='';
 try{
  log('Loading the Sentry tracing SDK…');
  if(!window.Sentry)await new Promise((ok,fail)=>{
   const script=document.createElement('script');
   script.src='https://browser.sentry-cdn.com/11.29.0/bundle.tracing.min.js';
   script.onload=()=>window.Sentry?.startSpan?ok():fail(Error('Sentry tracing API missing'));script.onerror=()=>fail(Error('SDK download failed'));document.head.append(script);
  });
  log('Checking the tracing SDK with a local collector.');
  const localEnvelopes=[];
  const probe=Sentry.init({dsn:'https://0123456789abcdef0123456789abcdef@o1.ingest.us.sentry.io/1',defaultIntegrations:false,tracesSampleRate:1,sendClientReports:false,transport:()=>({send:async e=>{localEnvelopes.push(...e[1].map(x=>x[0].type));return {statusCode:200}},flush:async()=>true})});
  try{
   const fixture=async(stage,data)=>({...await Autopsy.local(stage,data),model:'probe',usage:{input:1,output:1}});
   const check=await AgentTraces.record(Sentry,Autopsy.cases[0],{MODEL_NAME:'probe',MODEL_PROVIDER:'fixture'},fixture);
   if(check.runs[0].traceId===check.runs[1].traceId)throw Error('Trace IDs collided');
   await Autopsy.verifyPair(check);
   await probe.flush(2000);
   if(!localEnvelopes.length)throw Error('Missing SDK envelopes');
   log('Local collector verified two distinct traces. Items: '+localEnvelopes.join(', '));
  }finally{await probe.close(2000)}
  log('Loading Transformers.js…');decide=await load();
  for(const c of Autopsy.cases){
   const pair=[];
   for(const patched of [false,true]){
    const run=await Autopsy.experiment(c,patched,{decide});
    pair.push(run.events[0].result.value+' '+run.verdict+' / '+run.tokens+' tokens');
   }
   log(c.name+': '+pair.join(' → '));
  }
  el('send').disabled=false;log('Rehearsal complete. No traces sent.');
 }catch(e){log('Rehearsal stopped: '+e.message);el('warm').disabled=false}
};
el('send').onclick=async()=>{
 const out=document.createElement('pre');el('results').append(out);
 el('send').disabled=true;
 try{
  const dsn=el('dsn').value.trim();
  AgentTraces.validateDsn(dsn);
  if(destination&&dsn!==destination)throw Error('Reload before switching projects');
  if(!destination){
   Sentry.init({dsn,environment:'hackathon',tracesSampleRate:1,sendDefaultPii:false,defaultIntegrations:false,sendClientReports:false,beforeSend:()=>null});
   destination=dsn;el('dsn').disabled=true;
  }
  for(const c of Autopsy.cases.filter(x=>[x.id,'all'].includes(el('which').value))){
   phase='collecting agent steps';
   const pair=await AgentTraces.record(Sentry,c,{MODEL_NAME:modelName,MODEL_PROVIDER:'transformers.js'},decide);
   phase='validating the recorded steps';
   if(pair.runs[0].traceId===pair.runs[1].traceId)throw Error('Trace IDs collided');
   await Autopsy.verifyPair(pair);
   phase='displaying results';
   for(const r of pair.runs){
    const model=r.events.filter(x=>x.type==='model');
    out.append([c.id,r.patched?'patched':'baseline',r.verdict,r.ms.toFixed(1)+' ms',r.tokens-model.length+' in',model.length+' out',model.map(x=>x.result.value).join('/'),r.traceId].join(' · ')+'\n');
   }
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(pair)],{type:'application/json'}));
   a.download='run-'+c.id+'-'+pair.id+'.json';a.textContent='Save '+c.name+' for Import run';out.append(a,'\n');
  }
  out.append(await Sentry.flush(12000)?'Queue cleared. Check each trace in Sentry.':'Queue timeout. Check before retrying.');
 }catch(e){out.append('Stopped while '+phase+'. '+(['Trace IDs collided','Inconsistent run','Invalid model result','Missing logits','Use a Sentry US or EU project DSN.'].includes(e.message)?e.message:e.name))}
 finally{el('send').disabled=false}
};

// Import and trace capture are separate sessions. Do not load remote scripts
// while the user is reviewing private files.
function clearPreview(){
 const link=el('markdown');
 if(link.href)URL.revokeObjectURL(link.href);
 link.removeAttribute('href');link.hidden=true;
 el('preview').textContent='';
}
el('reports').onchange=()=>{
 clearPreview();
 el('warm').disabled=true;
 el('prepare').disabled=!el('reports').files.length;
};
el('prepare').onclick=async()=>{
 clearPreview();
 el('prepare').disabled=el('reports').disabled=true;
 try{
  const pairs=[];
  for(const file of el('reports').files){
   if(file.size>500000||!file.name.endsWith('.json'))throw Error();
   pairs.push(JSON.parse(await file.text()));
  }
  const draft=await Autopsy.devReport(pairs);
  const link=el('markdown');
  link.href=URL.createObjectURL(new Blob([draft],{type:'text/markdown;charset=utf-8'}));
  link.hidden=false;
  el('preview').textContent=draft;
 }catch{
  el('preview').textContent='No draft created. Use distinct, valid model reports from one model, up to 500 KB each.';
 }finally{
  el('prepare').disabled=el('reports').disabled=false;
 }
};
