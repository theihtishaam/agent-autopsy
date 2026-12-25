'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {all,sample}=require('./plan.cjs');
function retry(code,tries){return tries<=2&&(code===408||code===429||code===500||(code>=502&&code<=504))}
for(const row of all)row.manifest.tests.forEach((id,j)=>{
 const {code,tries,expected}=sample(row.ordinal,j);
 // Inject a known wrong boolean at selected positions. Keep the oracle untouched.
 const invert=(j+row.ordinal*17)%row.size<row.bad;
 test(id,()=>assert.equal(retry(code,tries)!==invert,expected));
});
