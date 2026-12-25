'use strict';
// Fixed design. No feedback from an inference run is used in selecting cases.
// Synthetic examples exercise boundary behavior of a retry policy.
const regions=['FRA','DXB','SIN','LHR','YUL'];
const status=[200,202,204,301,400,401,404,408,409,429,500,502,503,504,505,511];
function plan(i){
 const size=5+((i*37+13)%93);
 const tests=Array.from({length:size},(_,j)=>'case'+String(i+1).padStart(3,'0')+'/check'+(j+1));
 const region=regions[i%regions.length],suite='retry';
 const type=Math.floor(i/2)%5;
 const bad=i%2===1?[1,Math.min(2,size),Math.max(1,Math.floor(size/4)),size-1,size][type]:0;
 return {manifest:{build:'R-'+(1200+i),region,suite,attempt:'run-'+(i+1),tests},bad,size,ordinal:i};
}
function sample(i,j){
 const code=status[(i*7+j*3)%status.length];
 const tries=(i+7*j)%5;
 const expected=tries<3&&[408,429,500,502,503,504].includes(code);
 return {code,tries,expected};
}
const all=Array.from({length:100},(_,i)=>plan(i));
module.exports={all,sample,plan};
