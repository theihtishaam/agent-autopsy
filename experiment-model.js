'use strict';
function measureDecision(pipe,Tensor,modelName,reverse=false){
 const labels=['A','B','C'].map(x=>Array.from(pipe.tokenizer(x,{add_special_tokens:false}).input_ids.data,Number));
 if(new Set(labels.flat()).size!==3||labels.some(x=>x.length!==1))throw Error('Expected single-token labels');
 return async(stage,data)=>{
  const route=stage==='route';
  const prompt=route?'Which test suite is this about? '+data.query+'\nOptions:\nA. network\nB. checkout\nC. login\nAnswer:':
   'Release report for '+data.region+'. Tests: '+data.total+'. Failed: '+data.failed+'. Are there any failures?\nOptions:\nA. no\nB. yes\nAnswer:';
  const text=reverse&&!route?prompt.replace('A. no\nB. yes','A. yes\nB. no'):prompt;
  const encoded=pipe.tokenizer(text);
  const scores=await pipe.model({...encoded,decoder_input_ids:new Tensor('int64',BigInt64Array.from([0n]),[1,1])});
  const choices=route?['network','checkout','login']:(reverse?['FAIL','PASS']:['PASS','FAIL']);
  const logits=choices.map((_,i)=>scores.logits.data[labels[i][0]]);
  if(!logits.every(Number.isFinite))throw Error('Missing logits');
  const value=choices[logits.indexOf(Math.max(...logits))];
  return {model:modelName,value,letter:'ABC'[logits.indexOf(Math.max(...logits))],logits:logits.map(x=>+x.toFixed(5)),usage:{input:encoded.input_ids.data.length,output:1}};
 };
}
if(typeof module==='object')module.exports=measureDecision;
