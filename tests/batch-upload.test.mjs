import test from 'node:test';
import assert from 'node:assert/strict';
import {uploadBatchOriginal,batchLimits,batchTransferBytes} from '../apps/workspace/lib/batch-upload.mjs';
const ticket={uploadId:'upload-a',url:'https://fixture-123.cos.ap-guangzhou.myqcloud.com/incoming/a.txt',headers:{'Content-Type':'application/octet-stream','x-cos-forbid-overwrite':'true'}};
function entry(){return {file:new File(['hello'],'a.txt'),filename:'a.txt',category:'archive'};}
test('ambiguous completion reuses its operation and does not upload or hash the original again',async()=>{
  const row=entry();let puts=0,hashes=0,posts=[];
  const hash=async()=>{hashes++;return 'hash';},put=async()=>{puts++;},onCheckpoint=id=>row.uploadId=id;
  let lost=true;
  const fetchImpl=async(_,options)=>{const body=JSON.parse(options.body);posts.push(body);if(!body.uploadId)return Response.json(ticket);if(lost){lost=false;throw Error('lost response');}return Response.json({id:'resource-a',documentVersion:'v1'});};
  await assert.rejects(uploadBatchOriginal({entry:row,hash,put,fetchImpl,onCheckpoint}),{code:'BATCH_NETWORK_UNCONFIRMED'});
  const result=await uploadBatchOriginal({entry:row,hash,put,fetchImpl,onCheckpoint});
  assert.equal(result.id,'resource-a');assert.equal(puts,1);assert.equal(hashes,1);assert.deepEqual(posts.slice(1),[{uploadId:'upload-a'},{uploadId:'upload-a'}]);
});
test('a lost PUT response is verified, while a confirmed absent original clears the checkpoint',async()=>{
  for(const absent of [false,true]){
    const row=entry();let puts=0;
    const fetchImpl=async(_,options)=>JSON.parse(options.body).uploadId?(absent?Response.json({code:'UPLOAD_NOT_RECEIVED'},{status:409}):Response.json({id:'saved'})):Response.json(ticket);
    const job=uploadBatchOriginal({entry:row,hash:async()=>'',put:async()=>{puts++;throw Error('lost PUT response');},fetchImpl,onCheckpoint:id=>row.uploadId=id});
    if(absent){await assert.rejects(job,{code:'UPLOAD_NOT_RECEIVED'});assert.equal(row.uploadId,null);}else assert.equal((await job).id,'saved');
    assert.equal(puts,1);
  }
});
test('batch filename conflicts never grant or execute an overwrite',async()=>{
  let put=0;
  await assert.rejects(uploadBatchOriginal({entry:entry(),hash:async()=>'',put:async()=>put++,fetchImpl:async()=>Response.json({code:'FILENAME_EXISTS'},{status:409})}),{code:'FILENAME_EXISTS'});
  assert.equal(put,0);
});
test('score uploads omit source hashing and traffic estimate counts only one original',async()=>{
  const row={...entry(),category:'score',scoreSearch:{originalTitle:'ほらね、',authorHint:'',confirmed:true}};let first;
  await uploadBatchOriginal({entry:row,hash:async()=>assert.fail('score needs no original hash'),put:async()=>{},fetchImpl:async(_,options)=>{
    const body=JSON.parse(options.body);if(!body.uploadId){first=body;return Response.json(ticket);}return Response.json({id:'saved'});
  }});
  assert.equal(first.sha256,undefined);assert.deepEqual(first.scoreSearch,row.scoreSearch);assert.equal(batchTransferBytes([row]),5);
  assert.equal(batchTransferBytes([entry()]),5+8+11);
  assert.deepEqual(batchLimits(),{generationConcurrency:8,sourceBytes:104857600,maxFiles:100});
  assert.equal(batchLimits({CHOIR_BATCH_GENERATION_CONCURRENCY:'2'}).generationConcurrency,2);
  assert.equal(batchLimits({CHOIR_BATCH_GENERATION_CONCURRENCY:'999'}).generationConcurrency,16);
});
