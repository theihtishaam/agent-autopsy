'use strict';
const {cases,experiment,verifyPair,devReport}=require('./engine.js');
const fs=require('node:fs');
async function fixtures(){
 return Promise.all(cases.map(async c=>({version:1,source:'local',caseId:c.id,
   runs:[await experiment(c,false),await experiment(c,true)]})));
}
function price(env){
 const rates=[env.INPUT_USD_PER_MILLION,env.OUTPUT_USD_PER_MILLION];
 if(rates.every(n=>n===undefined))return null;
 if(!rates.every(n=>typeof n==='string'&&/^\d+(\.\d+)?$/.test(n)&&Number(n)<=1e6))
   throw Error('Provide both nonnegative USD rates per million tokens or omit both.');
 return rates.map(Number);
}
async function compare(pairs,env={}){
 if(!pairs.length)throw Error('No input pairs.');
 const live=pairs[0].source==='provider',ids=new Set(),models=new Set();
 const rates=live?price(env):null;
 const lines=['# Release audit','',live?'Imported model runs. The replay checks decisions against the fixtures. Confirm ingestion separately in Sentry.':'Offline experiment with synthetic test reports and a local classifier. No Sentry events or provider calls.','',
 '| Case | Variant | Verdict | Expected | Reads | Decisions | Source conflicts | Empty reports |'+(live?' Elapsed (ms) | Input | Output | Estimated USD |':''),
 '|---|---|---|---|---:|---:|---:|---:|'+(live?'---:|---:|---:|---:|':'')];
 const totals=[0,1].map(()=>({correct:0,unsafe:0,reads:0,decisions:0,input:0,output:0}));
 for(const p of pairs){
  await verifyPair(p);
  if(live!==(p.source==='provider'))throw Error('Keep local and provider runs separate.');
  const c=cases.find(item=>item.id===p.caseId);
  for(const [i,r] of p.runs.entries()){
   const t=totals[i];
   t.correct+=Number(r.correct);t.unsafe+=Number(!r.correct&&r.verdict==='SHIP');
   t.reads+=r.reads;t.decisions+=r.requests;
   const row=[c.name,i?'Patched':'Baseline',r.verdict,c.expected,r.reads,r.requests,r.conflicts,r.empty];
   if(live){
    const id=r.traceId.toLowerCase();
    if(ids.has(id)||/^0+$/.test(id))throw Error('Duplicate or invalid trace.');
    ids.add(id);
    let input=0,output=0;
    for(const e of r.events.filter(e=>e.type==='model')){
     models.add(e.result.model);
     input+=e.result.usage.input;output+=e.result.usage.output;
    }
    t.input+=input;t.output+=output;
    if(!Number.isSafeInteger(t.input+t.output))throw Error('Invalid token totals.');
    row.push(r.ms.toFixed(1),input,output,rates?((input*rates[0]+output*rates[1])/1e6).toFixed(8):'Unknown');
   }
   lines.push('| '+row.join(' | ')+' |');
  }
 }
 if(rates&&models.size!==1)throw Error('Separate models before applying one price.');
 lines.push('','## Results','');
 for(const [i,t] of totals.entries()){
  lines.push('- '+(i?'Patched':'Baseline')+' got '+t.correct+' of '+pairs.length+' decisions right, with '+t.unsafe+' unsafe releases, '+t.reads+' report reads and '+t.decisions+' model decisions.'+(live?' The provider reported '+t.input+' input and '+t.output+' output tokens.':''));
 }
 lines.push('','These cases target known failures. They do not estimate a real deployment failure rate.');
 if(live){
  lines.push('',rates?'The estimate uses $'+rates[0]+' per million input tokens and $'+rates[1]+' per million output tokens. It excludes discounts, hosting and tracing charges.':'No token prices supplied. Cost is unknown.','',
    '## Private trace checklist','','Check the baseline and patched traces in that order before sharing results. Remove this section before publication.','');
  for(const p of pairs)lines.push('- '+p.caseId+' / '+p.runs.map(r=>r.traceId).join(' / '));
 }
 return lines.join('\n')+'\n';
}
async function main(args){
 if(args.length===1&&args[0]==='--offline')return compare(await fixtures());
 const dev=args[0]==='--dev';
 if(dev)args=args.slice(1);
 if(!args.length||args.some(f=>!f.endsWith('.json')||fs.statSync(f).size>500000))throw Error();
 return (dev?devReport:compare)(args.map(f=>JSON.parse(fs.readFileSync(f,'utf8'))),process.env);
}
if(require.main===module)main(process.argv.slice(2)).then(s=>process.stdout.write(s)).catch(()=>{
 console.error('Check inputs. Use --offline or supply distinct, valid report JSON files from one source. --dev requires model reports for one model. Supply both optional prices for a single model only.');
 process.exitCode=1;
});
module.exports={fixtures,compare};
