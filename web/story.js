'use strict';
const $=id=>document.getElementById(id),put=(id,val)=>$(id).textContent=val;
const proof=[
 ['baseline','The wrong report','Frankfurt asked. Dubai answered.','The cache key omits the region. The FRA request returns DXB, a hit with zero failures.'],
 ['patched','The correct report','Frankfurt really did fail 31 tests.','The repaired key ends in FRA. Sentry shows a fresh read, the correct source and 31 failed tests out of 200.'],
 ['model','The model still says PASS','Correct evidence, incorrect answer.','The next model call returned PASS on the repaired path. This is a constrained decision from FLAN-T5 Small. The cost field is a dashboard estimate.'],
 ['gate','The release stops','The independent rule says HOLD.','The gate checks raw failures even when the model says PASS. The recorded verdict is HOLD.']
];
function select(n){
 const [file,name,,caption]=proof[n];$('shot').src=file+'.jpg';$('shot').alt='Sentry waterfall · '+caption;
 $('openImage').href=file+'.jpg';put('caption',caption);
 [...$('steps').children].forEach((b,i)=>b.setAttribute('aria-pressed',i===n))
}
proof.forEach(([,name,help],n)=>{
 const button=document.createElement('button');
 const no=document.createElement('small'),sub=document.createElement('span');
 no.textContent='0'+(n+1);sub.textContent=help;button.append(no,name,sub);
 button.onclick=()=>select(n);$('steps').append(button)
});
let scoped=false,enforced=false;
function explain(){
 const from=scoped?'FRA':'DXB', failed=scoped?31:0;
 const result=Autopsy.audit({release:'R-104',suite:'network',regions:['DXB','FRA']},'R-104,network,DXB,DXB,200,0\nR-104,network,FRA,'+from+',200,'+failed);
 const blocked=enforced&&result.status==='HOLD';
 $('scope').setAttribute('aria-pressed',scoped);$('guard').setAttribute('aria-pressed',enforced);
 put('kind',scoped===enforced?(scoped?'Repaired · safe':'Original · unsafe'):'What-if replay');
 put('from',from);put('city',scoped?'Frankfurt':'Dubai');put('hit',scoped?'Fresh read':'Cache hit');
 put('key','R-104/network'+(scoped?'/FRA':''));document.querySelector('.wire').classList.toggle('good',scoped);
 put('count',failed+' / 200');put('model',enforced&&!scoped?'Skipped':'PASS');
 put('decision',blocked?'HOLD':'SHIP');$('decision').className=blocked?'good':'bad';
 put('story',scoped?(enforced?'Correct decision. The independent rule blocked this build because 31 tests failed. The model’s PASS cannot override the evidence.':'Fixing the cache exposes 31 failures. Reuse the recorded PASS without a separate rule and the release still goes through.'):(enforced?'The check rejects Dubai’s report for Frankfurt before review. The release stops, but the real failure count is still unknown.':'The original agent would ship. It reused Dubai’s result and missed all 31 Frankfurt failures. Try the two fixes below.'));
 put('step',!scoped?'Fix the cache →':!enforced?'Enforce the rule →':'Inspect the evidence ↓');
 select(scoped?(enforced?3:2):0);
}
$('scope').onclick=()=>{scoped=!scoped;explain()};$('guard').onclick=()=>{enforced=!enforced;explain()};
$('step').onclick=()=>{if(!scoped)scoped=true;else if(!enforced)enforced=true;else{select(3);location.hash='proof';$('proof').scrollIntoView();return}explain()};
$('reset').onclick=()=>{scoped=enforced=false;explain()};explain();
let modelRunner;
async function run(fresh){
 $('live').disabled=$('repeat').disabled=true;
 try{
 if(fresh&&!modelRunner){
  put('outputs','Loading the model for this device. The recorded evidence above stays unchanged.');
  const {pipeline,env,Tensor}=await import('https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2/dist/transformers.min.js');
  env.allowLocalModels=false;env.backends.onnx.wasm.numThreads=1;
  const name='Xenova/flan-t5-small';const pipe=await pipeline('text2text-generation',name,{quantized:true});
  modelRunner=flanDecision(pipe,Tensor,name);
 }
 const lines=[fresh?'New local inference · FLAN-T5 Small':'Replay · fixed model responses, fresh tool reads'];
 for(const patched of [false,true]){
  const decide=fresh?modelRunner:async stage=>({value:stage==='route'?'network':'PASS',model:'recorded decision'});
  const r=await Autopsy.experiment(Autopsy.cases[0],patched,{decide});
  const read=r.events.filter(e=>e.type==='tool').at(-1).result;
  const decisions=r.events.filter(e=>e.type==='model').map(e=>e.result.value);
  lines.push((patched?'Both fixes':'Original')+' · source '+read.source+' · '+read.failed+'/'+read.total+' failed · '+decisions.join(' / ')+' → '+r.verdict+(fresh?' · '+r.tokens+' tokens · '+r.ms.toFixed(1)+' ms':''));
  if(decisions[0]!=='network')lines.push('Wrong suite selected. This run cannot establish the regional result.');
 }
 put('outputs',lines.join('\n'));
 }catch{put('outputs','Model unavailable on this device. Check downloads and browser support, or use Replay decisions. No new result was recorded.')}
 finally{$('live').disabled=$('repeat').disabled=false}
}
$('live').onclick=()=>run(true);$('repeat').onclick=()=>run(false);
const example=$('csv').value,policy=$('policy').value;
function check(){
 $('save').disabled=true;const output=$('audit');output.replaceChildren();
 try{
  const [release,suite,...regions]=$('policy').value.split(',').map(x=>x.trim());
  const rules={release,suite,regions};
  const r=Autopsy.audit(rules,$('csv').value);
  const title=document.createElement('strong');title.textContent=r.status+' · '+r.keep+' of '+regions.length+' reports usable';output.append(title);
  for(const row of r.checks){const el=document.createElement('div');el.className=row.issues.length?'bad':'good';
   el.textContent=[row.region,row.action,...row.issues].join(' · ');output.append(el)}
  $('save').disabled=false;return rules
 }catch{output.textContent='Check your policy and six columns. Use one row per required region and whole counts. No header.'}
}
$('csv').oninput=$('policy').oninput=check;
$('example').onclick=()=>{$('csv').value=example;$('policy').value=policy;check()};
$('clean').onclick=()=>{$('csv').value=example.replace('FRA,DXB','FRA,FRA').replace('45,2','45,0');$('policy').value=policy;check()};
$('save').onclick=()=>{const rules=check();if(!rules)return;
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([Autopsy.guardFile(rules)],{type:'text/javascript'}));
 a.download='release-check.cjs';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)};
check();
