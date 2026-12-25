'use strict';
// The manifest comes from a trusted plan, independently of the test worker.
const fs=require('node:fs');
const valid=x=>typeof x==='string'&&/^[\w][\w./-]{0,115}$/.test(x);
function decide(plan,report) {
 const issues=new Set(), add=x=>issues.add(x);
 const ids=plan?.tests;
 if(!Array.isArray(ids)||ids.length<1||ids.length>50000||!ids.every(valid)||new Set(ids).size!==ids.length||
   !['build','suite','region','attempt'].every(k=>valid(plan[k])))throw Error('Invalid trusted manifest');
 const todo=new Set(ids),seen=new Set();
 if(!report||!Array.isArray(report.tests)||report.tests.length>50000)throw Error('Invalid test evidence');
 for(const k of ['build','suite','region','attempt'])if(report[k]!==plan[k])add(k+' mismatch');
 let failed=0,passed=0;
 for(const t of report.tests){
  if(!valid(t?.id)){add('invalid id');continue}
  if(seen.has(t.id)){add('duplicate test');continue}
  seen.add(t.id);
  if(!todo.delete(t.id)){add('unexpected test');continue}
  if(t.status==='pass')passed++;
  else if(t.status==='fail'){failed++;add('failed assertion')}
  else add('incomplete test');
 }
 if(todo.size)add('missing test');
 if(report.finished!==true)add('no completion marker');
 if(report.exitCode!==0)add('worker did not exit cleanly');
 return {decision:issues.size?'HOLD':'SHIP',passed,failed,missing:todo.size,issues:[...issues]};
}
if(require.main===module){
 try{
  const [plan,report]=process.argv.slice(2).map(p=>JSON.parse(fs.readFileSync(p,'utf8')));
  const result=decide(plan,report);
  console.log(JSON.stringify(result));process.exitCode=result.decision==='SHIP'?0:1;
 }catch(e){console.error('HOLD. Expected a trusted test plan and a readable JSON report.');process.exitCode=2}
}
module.exports={decide};
