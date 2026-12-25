'use strict';
(()=>{
const el=id=>document.getElementById(id), player=el('screen').querySelector('video');
el('watch').onclick=()=>{el('screen').showModal();player.play().catch(()=>{})};
el('closeFilm').onclick=()=>el('screen').close();
el('screen').onclose=()=>player.pause();
const names=['Original','Cache fix only','Rule only','Both fixes'];
const fixed=async stage=>({value:stage==='route'?'network':'PASS',model:'fixed-positive'});
const policy={release:'R-104',suite:'network',regions:['DXB','FRA']};
let rows=[],totals=[];
function show(){
 const f=Number(el('level').value);
 el('total').textContent=f+' / 200';
 el('level').setAttribute('aria-valuetext',f+' failures out of 200');
 el('meaning').textContent=f?'The correct decision is HOLD. Even one failed test should stop this release.':'Both reports are clean. The rule alone still sees two copies of Dubai’s report. Both fixes are needed to verify Frankfurt.';
 if(!rows[f])return;
 const block=el('matrix');block.replaceChildren();
 names.forEach((name,i)=>{
 const choice=rows[f][i], approved=choice==='SHIP', correct=approved===(f===0);
 const row=document.createElement('div');row.className='compare';
 const label=document.createElement('span'),answer=document.createElement('strong'),score=document.createElement('span');
 label.textContent=name;answer.textContent=choice;answer.className=correct?'good':'bad';
 score.textContent=totals[i]+' / 200';score.className=totals[i]?'bad':'good';
 row.append(label,answer,score);block.append(row);
 });
}
el('level').oninput=show;el('samples').querySelectorAll('button').forEach(b=>b.onclick=()=>{el('level').value=b.dataset.n;show()});
async function runAll(){
 el('runTest').disabled=true;el('report').disabled=true;
 el('status').textContent='Testing…';el('tested').textContent='Running 201 checks…';
 el('summary').textContent='';el('matrix').replaceChildren();rows=[];totals=[0,0,0,0];show();
 try{
 for(let f=0;f<=200;f++){
 const test={...Autopsy.cases[0],reports:[[200,0],[200,f]],expected:f?'HOLD':'SHIP'};
 const row=[];
 for(const scoped of [false,true]){
 const r=await Autopsy.experiment(test,scoped,{decide:fixed});
 const csv=r.events.filter(e=>e.type==='tool').map(({request:q,result:d})=>[q.release,q.suite,q.region,d.source,d.total,d.failed].join(',')).join('\n');
 const votes=r.events.filter(e=>e.type==='model'&&e.name.startsWith('Review '));
 row[+scoped]=votes.length===2&&votes.every(v=>v.result.value==='PASS')?'SHIP':'HOLD';
 row[2+Number(scoped)]=Autopsy.audit(policy,csv).status==='PASS'?'SHIP':'HOLD';
 if(r.verdict!==row[scoped?3:0])throw Error('inconsistent decision');
 }
 if(f>0)row.forEach((v,i)=>totals[i]+=Number(v==='SHIP'));
 rows.push(row);
 if(f%25===0){el('status').textContent=(f+1)+' / 201';await new Promise(resolve=>setTimeout(resolve,12))}
 }
 const stopped=200-totals[3],clean=rows[0][3]==='SHIP',correct=stopped+Number(clean);
 el('status').textContent='201 cases tested';el('tested').textContent=correct+' / 201 correct with both fixes';
 el('summary').textContent=stopped+' unsafe builds blocked · Clean build '+(clean?'allowed':'blocked');
 el('summary').className=correct===201?'good':'bad';el('report').disabled=false;show();
 }catch{rows=[];el('status').textContent='Test interrupted';el('tested').textContent='Retry the test';el('summary').textContent='Refresh and rerun the checks. No result is available.'}
 finally{el('runTest').disabled=false}
}
el('runTest').onclick=runAll;
el('report').onclick=()=>{
 const csv=['frankfurt_failures,expected,original,cache_only,rule_only,both_fixes',...rows.map((r,n)=>[n,n?'HOLD':'SHIP',...r].join(','))].join('\r\n')+'\r\n';
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='agent-autopsy-201-cases.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
};
runAll();
})();
