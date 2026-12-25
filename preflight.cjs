'use strict';
const {provider,validateDsn}=require('./live.cjs');
function readiness(env=process.env,resolve=require.resolve){
  const checks=[];
  const check=(label,fn)=>{try{if(!fn())throw Error();checks.push({label,status:'OK'})}catch{checks.push({label,status:'MISSING OR INVALID'})}};
  check('Node 22.14+',()=>{const [major,minor]=process.versions.node.split('.').map(Number);return major>22||major===22&&minor>=14});
  check('Installed Sentry SDK',()=>resolve('@sentry/node'));
  check('US or EU project DSN',()=>validateDsn(env.SENTRY_DSN));
  check('Provider and model configuration',()=>env.MODEL_PROVIDER&&provider(env));
  return checks;
}
module.exports={readiness};
if(require.main===module){
 const rows=readiness();console.table(rows);
 console.log('Local configuration only. No model or Sentry requests were sent.');
 if(rows.some(x=>x.status!=='OK'))process.exitCode=1;
}
