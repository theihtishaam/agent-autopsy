'use strict';
// node release-check.cjs < reports.csv  (release,suite,requested,source,total,failed; no header)
function audit(policy,csv){
 const bad=()=>{throw Error('Use one release and suite, unique regions and whole counts. Check the six columns on each line.')};
 const valid=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$/.test(x);
 if(!policy||!valid(policy.release)||!valid(policy.suite)||!Array.isArray(policy.regions)||!policy.regions.length||policy.regions.length>100||
  policy.regions.some(x=>!valid(x))||new Set(policy.regions).size!==policy.regions.length||typeof csv!=='string'||csv.length>65000)bad();
 const byRegion=new Map();
 for(const line of csv.trim().split(/\r?\n/)){
  if(!line.trim())continue;
  const fields=line.split(',').map(x=>x.trim());
  if(fields.length!==6||!fields.slice(0,4).every(valid)||!fields.slice(4).every(x=>/^(0|[1-9][0-9]{0,8})$/.test(x)))bad();
  const [release,suite,target,source,total,failed]=fields;
  if(!policy.regions.includes(target)||+failed>+total)bad();
  const issues=[];
  if(release!==policy.release)issues.push('wrong build '+release);
  if(suite!==policy.suite)issues.push('wrong suite '+suite);
  if(source!==target)issues.push('source '+source);
  if(!+total)issues.push('empty suite');
  if(+failed)issues.push(failed+' of '+total+' failed');
  if(byRegion.has(target))issues.push('duplicate result');
  byRegion.set(target,issues);
 }
 const checks=policy.regions.map(region=>{
  const issues=byRegion.get(region)||['no report'];
  return {region,issues,action:!issues.length?'Keep':issues.length===1&&issues[0].endsWith(' failed')?'Investigate':'Rerun'};
 });
 const keep=checks.filter(x=>x.action==='Keep').length;
 return {status:keep===checks.length?'PASS':'HOLD',keep,checks};
}
const policy={"release":"R-205","suite":"network","regions":["DXB","FRA","LHR","SIN"]};
try {const result=audit(policy,require('node:fs').readFileSync(0,'utf8')); console.log(JSON.stringify(result,null,2)); process.exitCode=result.status==='PASS'?0:1;} catch {console.error('Invalid evidence or policy. Check the input format.');process.exitCode=2;}
