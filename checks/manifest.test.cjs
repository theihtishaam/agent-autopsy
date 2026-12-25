'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const compare=require('./compare.cjs');
const {decide}=require('./gate.cjs');
const plan=require('./receipts/clean-plan.json');
const clean=require('./receipts/clean.json');
const clone=()=>structuredClone(clean);

test('Compare 400 reports with measured totals from the original command-line checker',()=>{
  const stats=compare();
  const rows=Object.entries(stats).filter(([mode])=>mode!=='complete').map(([,v])=>v);
  assert.equal(rows.reduce((n,r)=>n+r.count,0),350);
  assert.equal(rows.reduce((n,r)=>n+r.oldShip,0),250);
  assert.equal(rows.reduce((n,r)=>n+r.newShip,0),0);
  assert.equal(stats.complete.newShip,50);
});
test('A permutation of every valid ID still passes',()=>{
  const report=clone();report.tests.reverse();
  assert.equal(decide(plan,report).decision,'SHIP');
});
test('Duplicate cannot replace the missing ID even with an exact row count',()=>{
  const report=clone();report.tests[0]=report.tests[1];
  const r=decide(plan,report);
  assert.equal(r.decision,'HOLD');assert.equal(r.missing,1);
  assert.deepEqual(new Set(r.issues),new Set(['duplicate test','missing test']));
});
test('An extra unknown ID remains a hold even with every expected test present',()=>{
  const report=clone();report.tests.push({id:'other',status:'pass'});
  assert.equal(decide(plan,report).decision,'HOLD');
});
test('Test source and run must match even when all tests are green',()=>{
  for(const k of ['region','build','suite','attempt']) {
    const report=clone();report[k]+='-other';
    assert.deepEqual(decide(plan,report).issues,[k+' mismatch']);
  }
});
test('A malformed or duplicated trusted plan cannot authorize a run',()=>{
  for(const tests of [[],null,['t','t'],['bad id'],Array(50001).fill('x')]) {
    assert.throws(()=>decide({...plan,tests},clean));
  }
});
test('Incomplete status, missing completion and non-numeric exit code are not passes',()=>{
  for(const patch of [r=>delete r.finished,r=>r.exitCode='0',r=>r.tests[1].status='todo']) {
    const report=clone();patch(report);assert.equal(decide(plan,report).decision,'HOLD');
  }
});
test('Recorded measurements are the same ones used in the website',()=>{
  const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'../web/index.html'),'utf8');
  const evidence=JSON.parse(html.match(/^const evidence=(.*);$/m)[1]);
  assert.deepEqual(evidence.results,compare());
  assert.deepEqual(evidence.clean,require('./receipts/suite.json').rows.filter(x=>x.failed===0).map(x=>x.total));
  assert.ok(html.includes(decide.toString().replace(/\r\n/g,'\n')));
});
