'use strict';
const assert = require('node:assert/strict');
const {audit} = require('../web/engine.js');
const {decide} = require('./gate.cjs');
const {all} = require('./plan.cjs');
const recorded = require('./receipts/suite.json');
const regions = ['DXB','FRA','LHR','SIN'];
const modes = {
  complete() {},
  truncated(r) { r.tests.pop() },
  duplicate(r) { r.tests[0]={...r.tests[1]} },
  skipped(r) { r.tests[0].status='skip' },
  stale(r) { r.attempt='prior' },
  crash(r) { r.finished=false; r.exitCode=1 },
  wrongRegion(r) { r.region='ZZZ' },
  failed(r) { r.tests[0].status='fail'; r.exitCode=1 }
};
function compare() {
  const rows = all.filter(x=>x.bad===0);
  assert.equal(rows.length,50);
  const results={};
  for(const [key,change] of Object.entries(modes)) {
    let oldShip=0,newShip=0;
    for(const row of rows) {
      const region=regions[(row.ordinal/2)%4];
      const plan={...row.manifest,region,build:'R-205',suite:'network'};
      const report={...plan,finished:true,exitCode:0,tests:plan.tests.map(id=>({id,status:'pass'}))};
      change(report);
      const csv=regions.map(r=>[plan.build,plan.suite,r,r===region?report.region:r,
        r===region?report.tests.length:15,r===region?report.tests.filter(t=>t.status==='fail').length:0].join(',')).join('\n');
      const original=audit({release:plan.build,suite:plan.suite,regions},csv);
      const revised=decide(plan,report);
      assert.equal(revised.decision,key==='complete'?'SHIP':'HOLD',key+' / '+plan.attempt);
      oldShip+=Number(original.status==='PASS');
      newShip+=Number(revised.decision==='SHIP');
    }
    results[key]={count:rows.length,oldShip,newShip};
  }
  assert.deepEqual(results,recorded.byMode);
  return results;
}
if(require.main===module) console.table(compare());
module.exports=compare;
