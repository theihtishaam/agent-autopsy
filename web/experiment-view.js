'use strict';
(()=>{
 const $=id=>document.getElementById(id),txt=(id,s)=>$(id).textContent=s, saved=JSON.parse($('snapshot').textContent);
 const names=['“No” first','“Yes” first','Direct check'],label=['A. no · B. yes','A. yes · B. no','Counts only'];
 const el=(tag,cls='',str='')=>{let e=document.createElement(tag);e.className=cls;e.textContent=str;return e};
 const btn=(title,cb)=>{let e=el('button','',title);e.onclick=cb;return e};
 const add=(parent,...nodes)=>{parent.append(...nodes);return parent};
 const status=b=>b?'good':'bad',num=x=>Number(x.toFixed(2)),ms=x=>num(x)+' ms';
 let data,summary,focusIndex=4,armIndex=0,controller;
 function change(n){focusIndex=n;display()}
 Study.counts.forEach((f,i)=>$('samples').append(btn(String(f),()=>change(i))));
 names.forEach((n,i)=>$('switcher').append(btn(n,()=>{armIndex=i;trace()})));
 function trace(){
  const runs=summary.rows[focusIndex],run=runs[armIndex],sp=run.spans,max=Math.max(.1,...sp.map(e=>e.ms));
  $('switcher').querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',armIndex===i));
  txt('titleTrace',run.failed+' failed · '+names[armIndex]);
  txt('tracevalue',run.tokens+' tokens  /  '+ms(run.ms)+'  /  '+run.verdict);
  $('stack').replaceChildren();
  for(const r of sp){
   const kind=r.op==='gen_ai.chat'?'model':r.op==='audit.gate'?'gate':'tool';
   const bar=el('div','bar');bar.style.width=(100*r.ms/max)+'%';
   const title=kind==='tool'?'Read '+r.source:r.name;
   const end=kind==='tool'?r.failed+'/'+r.total+' failed':kind==='gate'?r.choice:r.choice+' · '+(r.input+r.output)+' tokens';
   $('stack').append(add(el('div','step '+kind),el('span','',title),add(el('div','track'),bar),el('div','digit',ms(r.ms)),el('div','col',end)));
  }
  const s=sp[4];txt('exact',s?'Release report for FRA. Tests: 200. Failed: '+run.failed+'. Are there any failures?\nOptions:\n'+label[armIndex].replace(' · ','\n')+'\nAnswer:\n\nA = '+s.scores[0]+'   B = '+s.scores[1]+'\nSelected '+s.letter+' → '+s.choice:'The direct check uses no model prompt for Frankfurt.\nThe model only selects the suite.');
 }
 function showMap(){
  $('map').replaceChildren();
  const step=matchMedia('(max-width:675px)').matches?4:8;
  for(let start=0;start<8;start+=step){
   const g=el('div','matrix'),part=summary.rows.slice(start,start+step);
   g.append(el('b','','Failed'));
   part.forEach(([run])=>g.append(el('div','cell title',run.failed)));
   for(let i=0;i<2;i++){
    g.append(el('b','',names[i]));part.forEach(r=>{
     let run=r[i],out=run.spans[4].choice;
     const c=el('div','cell '+status(out===(run.failed?'FAIL':'PASS'))+(run.failed===Study.counts[focusIndex]?' focus':''),out);
     c.setAttribute('aria-label',run.failed+' failed, '+names[i]+', model returned '+out);g.append(c);
    })
   }
   $('map').append(g);
  }
 }
 function display(){
  const rr=summary.rows[focusIndex],f=rr[0].failed,expected=f?'HOLD':'SHIP',answer=f?'FAIL':'PASS';
  $('samples').querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',focusIndex===i));
  txt('facts','FRA · '+f+' failed of 200   /   DXB · 0 failed of 200   /   Expected '+expected);
  $('cards').replaceChildren();rr.forEach((run,i)=>{
   const m=run.spans[4],box=el('article','arm'),opts=el('div','choices');
   if(m)label[i].split(' · ').forEach(x=>opts.append(el('span',m.letter===x[0]?'picked':'',x)));
   else opts.append(el('span','rule',f+' / 200 failed'));
   box.append(el('small','',['01 / “No” first','02 / “Yes” first','03 / Direct check'][i]),opts,
    add(el('div','verdict'),el('span','','Model review'),el('b',m?status(m.choice===answer):'choice',m?m.choice:'Skipped')),
    el('p','sub',m?'Selected '+m.letter+' · '+(m.choice==='PASS'?'no failures':'failures found'):'Model picks the suite only.'),
    el('hr'),add(el('div','verdict end'),el('span','','Release'),el('b',status(run.verdict===expected),run.verdict)),el('div','sub',run.tokens+' tokens · '+ms(run.ms)));
   $('cards').append(box);
  });
  const m=rr[0].spans[4],n=rr[1].spans[4];
  const note=m.choice!==n.choice?'The model picked '+m.letter+' twice. Switching the options changed what that letter meant.':'The model switched letters and kept the same verdict.';
  txt('lesson',note+' '+(!f?(rr.some(r=>r.verdict==='HOLD')?'A model veto blocked a clean build. The direct check let it through.':'All three versions let this clean build through.'):m.choice==='PASS'&&n.choice==='PASS'?'Both prompts missed the failures. The release check caught them.':'The count alone is enough to stop this release.'));
  showMap();trace();
 }
 function render(raw){
  const results=Study.summarize(raw.runs);summary=results;data=raw;
  const [a,b,c]=results.stats,pct=(100*(1-c.tokens/a.tokens)).toFixed(1);
  txt('summaryTop','Swapping “yes” and “no” changed the model’s answer on '+results.flips+' of 8 reports. Choose 0 to check a clean build, or 10 to see whether both prompts agree.');
  txt('origin',(raw===saved?'Recorded':'Your run')+' · FLAN-T5 Small · 24 runs');
  $('totals').replaceChildren();
  for(const [name,value,help] of [['Model tokens',a.tokens+' → '+c.tokens,pct+'% fewer across eight builds'],['Model calls',a.calls+' → '+c.calls,'One routing call per build'],['Correct decisions',c.correct+' / 8','Direct check · '+c.unsafe+' unsafe approvals']]){
   $('totals').append(add(el('div','stat'),el('span','',name),el('b','',value),el('span','',help)));
  }
  const tab=el('table'),head=el('tr');['Version','Calls','Tokens','Median time','Correct releases'].forEach(t=>head.append(el('th','',t)));tab.append(add(el('thead'),head));const body=el('tbody');
  results.stats.forEach((s,i)=>body.append(add(el('tr'),el('th','',names[i]),el('td','',s.calls),el('td','',s.tokens),el('td','',ms(s.median)),el('td','',s.correct+' / 8'))));
  tab.append(body);$('stats').replaceChildren(tab);$('restore').hidden=data===saved;display()
 }
 function download(name,mime,content){const a=document.createElement('a');a.download=name;a.href=URL.createObjectURL(new Blob([content],{type:mime}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}
 $('saveRuns').onclick=()=>download('Agent-Autopsy-runs.json','application/json',JSON.stringify(data,null,2));
 $('saveTable').onclick=()=>download('Agent-Autopsy-comparison.csv','text/csv',['failed,mode,run_order,model_FRA,letter,gate,expected,tokens,time_ms',...data.runs.map(r=>[r.failed,r.mode,r.order,r.spans[4]?.choice||'SKIP',r.spans[4]?.letter||'',r.verdict,r.failed?'HOLD':'SHIP',r.tokens,r.ms].join(','))].join('\r\n')+'\r\n');
 $('restore').onclick=()=>{render(saved);txt('status','Showing the original measurements.')};
 $('stop').onclick=()=>{controller?.abort();txt('status','Stopping after the current operation…')};
 $('run').onclick=async()=>{
  $('run').disabled=true;$('stop').hidden=false;$('progress').hidden=false;$('progress').removeAttribute('value');controller=new AbortController();
  const signal=controller.signal;
  try{
   const report=await Study.collect(s=>{if(signal.aborted)return;txt('status',s);const match=/^Run (\d+)/.exec(s);if(match)$('progress').value=+match[1]-1},signal);
   if(!signal.aborted){render(report);txt('status','Checked all 24 local traces. Your results are shown above.');$('focus').scrollIntoView()}else txt('status','Stopped. Previous data kept.');
  }catch(e){txt('status',signal.aborted?'Stopped. Previous data kept.':'Run could not be verified. Your last results are unchanged. Check the model download or try another browser.')}
  finally{$('run').disabled=false;$('progress').hidden=true;$('stop').hidden=true;controller=null}
 };
 render(saved);matchMedia('(max-width:675px)').addEventListener('change',showMap);
})();

