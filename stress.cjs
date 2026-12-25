'use strict';
// Hold model output constant. Vary only Frankfurt's failed count and cache scope.
// Evaluate each observed tool result with and without the independent CSV guard.
const {experiment, cases, audit} = require('./engine.js');
const approve = async stage => ({value: stage === 'route' ? 'network' : 'PASS', model: 'always-pass-stub'});
async function sweep(){
  const policy = {release:'R-104', suite:'network', regions:['DXB','FRA']};
  const rows = [];
  for (let failed=0; failed<=200; failed++){
    const example = {...cases[0], reports:[[200,0],[200,failed]], expected:failed?'HOLD':'SHIP'};
    for(const scoped of [false,true]){
      const run = await experiment(example, scoped, {decide:approve});
      const reports = run.events.filter(e=>e.type==='tool');
      const csv = reports.map(({request:q,result:r})=>
        [q.release,q.suite,q.region,r.source,r.total,r.failed].join(',')).join('\n');
      const guarded = audit(policy,csv).status==='PASS' ? 'SHIP':'HOLD';
      const labels = run.events.filter(e=>e.type==='model' && e.name.startsWith('Review ')).map(e=>e.result.value);
      const unguarded = labels.length===2 && labels.every(x=>x==='PASS')?'SHIP':'HOLD';
      rows.push({failed,scoped,reported:reports[1].result.failed,conflicts:run.conflicts,
        expected:example.expected,actual:run.verdict,guarded,unguarded});
    }
  }
  return rows;
}
function summarize(rows) {
  return [false,true].flatMap(scoped=>['unguarded','guarded'].map(rule=>{
    const subset=rows.filter(row=>row.scoped===scoped);
    return {key:scoped?'per region':'shared', rule, cases:subset.length,
      unsafeShips:subset.filter(row=>row.failed>0 && row[rule]==='SHIP').length,
      cleanHolds:subset.filter(row=>row.failed===0 && row[rule]==='HOLD').length,
      sourceConflicts:subset.reduce((n,row)=>n+row.conflicts,0)};
  }));
}
module.exports={sweep,summarize};
if(require.main===module) sweep().then(rows=>console.table(summarize(rows)));
