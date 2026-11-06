import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID,createHash } from "node:crypto";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {createStore} from "../apps/workspace/lib/store.mjs";
import {createRepository} from "../apps/workspace/lib/repository.mjs";
import {createDocumentGeneration} from "../apps/workspace/lib/document-generation.mjs";
import {generateDocumentMetadata} from "../apps/workspace/lib/document-generator.mjs";
import {extractDocumentText} from "../apps/workspace/lib/document-text.mjs";
import {documentBudget,encryptedRecordBytes} from "../apps/workspace/lib/document-budget.mjs";
import {generateScoreMetadata} from "../apps/workspace/lib/score-generator.mjs";
import {createDocumentModel} from "../apps/workspace/lib/document-model.mjs";
import {fixtureDocumentModel,fixtureScoreIdentity,fixtureScoreLyrics} from "./helpers/document-model.mjs";
const actor={id:"actor-a",mode:"live",active:true,isOfficer:true,department:"all",validUntil:"2099-01-01"};
async function setup(model=fixtureDocumentModel(),readStoredSource) {
  const entries=new Map(),store={get:async k=>structuredClone(entries.get(k)||null),put:async(k,v)=>{entries.set(k,structuredClone(v));},delete:async k=>{entries.delete(k);},list:async prefix=>[...entries.keys()].filter(k=>k.startsWith(prefix+"/"))};
  const repo=createRepository(store),version=randomUUID(),data=new TextEncoder().encode("内容标记 CHANNEL-731，活动日期10月29日。"),id=randomUUID();
  const sha256=createHash("sha256").update(data).digest("hex"),resource={id,filename:"test.txt",bytes:data.length,department:"all",storageKey:`archives/${version}.txt`,documentVersion:version,sha256,generationInitial:{state:"waiting_file"},updated:new Date().toISOString()};
  await repo.reserve(resource);await repo.publish(id,actor.id);
  await store.put("operations/"+version,{type:"cos-upload",resourceId:id,filename:resource.filename,bytes:data.length,sha256,publishedKey:resource.storageKey});
  const service=createDocumentGeneration({store,repo,model,readStoredSource});
  return {entries,store,repo,version,data,id,resource,service,model};
}
async function deliver(f) {
  const ticket=await f.service.start(actor,{version:f.version,conversation:f.version},async()=>actor);
  await f.service.receive(actor,{version:f.version,id:ticket.id,index:0,data:f.data});return ticket;
}
test("complete generation uses the parsed source once, commits version-bound metadata and cleans task records",async()=>{
  const f=await setup();await f.repo.editKeyword(f.id,{value:"人工备注"});const ticket=await deliver(f);
  await Promise.all([f.service.finish(actor,{version:f.version,id:ticket.id}),f.service.finish(actor,{version:f.version,id:ticket.id})]);
  const item=await f.repo.get(f.id);
  assert.equal(item.generation.state,"complete");assert.match(item.summary,/CHANNEL-731/);
  assert.deepEqual(item.keywords,["CHANNEL-731","人工备注"]);assert.equal(f.model.requests,3);
  assert.equal(await f.store.get("document-jobs/"+f.version),null);
  const result=await f.store.get("document-results/"+f.version);
  assert(encryptedRecordBytes(result)<=documentBudget(f.data.length).maxBytes);
  for(const field of ["state","counts","usage","budget","completedAt","model"])assert.equal(Object.hasOwn(result,field),false);assert(!JSON.stringify(result).includes("活动日期"));
  assert.deepEqual(await f.service.start(actor,{version:f.version,conversation:f.version},async()=>actor),{complete:true});
  assert.equal(f.model.requests,3);
});
test("wrong source and blank text fail before model calls; an explicit retry can complete",async()=>{
  const f=await setup(),ticket=await f.service.start(actor,{version:f.version,conversation:f.version},async()=>actor);
  await assert.rejects(f.service.receive({...actor,id:"other"},{version:f.version,id:ticket.id,index:0,data:f.data}),{code:"NOT_FOUND"});
  await f.service.receive(actor,{version:f.version,id:ticket.id,index:0,data:new Uint8Array(f.data.length).fill(65)});
  await assert.rejects(f.service.finish(actor,{version:f.version,id:ticket.id}),{code:"DOCUMENT_SOURCE_MISMATCH"});
  assert.equal(f.model.requests,0);assert.equal(await f.store.get("document-jobs/"+f.version),null);
  assert.equal((await f.repo.get(f.id)).generation.state,"waiting_file");
  const retry=await deliver(f);await f.service.finish(actor,{version:f.version,id:retry.id});assert.equal((await f.repo.get(f.id)).generation.state,"complete");
  await assert.rejects(extractDocumentText({filename:"blank.txt",data:new TextEncoder().encode(" \n ")}),{code:"DOCUMENT_NO_READABLE_TEXT"});
});
test("old jobs cannot publish onto a replacement or resurrect a deleted resource",async()=>{
  for(const remove of [false,true]) {
    let reached,proceed;const arrived=new Promise(r=>reached=r),gate=new Promise(r=>proceed=r);
    const f=await setup(fixtureDocumentModel({onFinal:async()=>{reached();await gate;}})),ticket=await deliver(f);
    const job=f.service.finish(actor,{version:f.version,id:ticket.id});await arrived;
    if(remove)await f.repo.removeConfirmed(f.id,f.resource.storageKey,actor.id);
    else await f.repo.replace(f.id,f.resource.storageKey,{storageKey:"archives/new.txt",documentVersion:randomUUID(),sha256:"new",summary:"",generationInitial:{state:"waiting_file"}});
    proceed();await assert.rejects(job);
    assert.equal(await f.store.get("document-results/"+f.version),null);assert.equal(await f.store.get("document-jobs/"+f.version),null);
    const item=await f.repo.get(f.id);if(remove)assert.equal(item,null);else assert.equal(item.summary,"");
  }
});
test("budgets grow with extracted text and count encryption overhead, capped at 100KiB",()=>{
  assert(documentBudget(10).maxBytes<documentBudget(10000).maxBytes);
  assert.equal(documentBudget(4*1024*1024).maxBytes,100*1024);
  assert(encryptedRecordBytes({text:"中文"})>Buffer.byteLength(JSON.stringify({text:"中文"})));
});
test("budget byte measurement matches the actual encrypted Blob envelope",async()=>{
  const directory=await mkdtemp(path.join(tmpdir(),"choir-budget-"));
  try {
    const store=createStore({NODE_ENV:"test",CHOIR_STORAGE:"local",CHOIR_LOCAL_DATA:directory,BETTER_AUTH_SECRET:randomUUID()+randomUUID()});
    for(const text of ["中文摘要🎵","a".repeat(10000)]) {
      const record={summary:text,keywords:["演出"]};await store.put("test/result",record);
      assert.equal(Buffer.byteLength(await readFile(path.join(directory,"test/result.json"))),encryptedRecordBytes(record));
    }
  }finally{await rm(directory,{recursive:true,force:true});}
});
test("unfinished reading and oversize output never become a completed result",async()=>{
  const source=new TextEncoder().encode("不可跳过的事实"),document=await extractDocumentText({filename:"test.txt",data:source});
  const final=async()=>({message:{content:JSON.stringify({summary:"摘要",keywords:[],reading_issues:[]})},usage:{}});
  await assert.rejects(generateDocumentMetadata({filename:"test.txt",source,document,model:{complete:final},budget:documentBudget(10)}),{code:"DOCUMENT_READ_INCOMPLETE"});
  const second=new TextEncoder().encode("不可截断的事实"),parsed=await extractDocumentText({filename:"test.txt",data:second});
  await assert.rejects(generateDocumentMetadata({filename:"test.txt",source:second,document:parsed,model:fixtureDocumentModel(),budget:documentBudget(10),fits:()=>false}),{code:"DOCUMENT_OUTPUT_BUDGET"});
  assert(second.every(byte=>byte===0));
});
test("provider failures expose only safe codes and bounded bodies",async()=>{
  const model=createDocumentModel({env:{DASHSCOPE_API_KEY:"private-test-key"},fetchImpl:async()=>new Response("do-not-reflect-private-provider-body",{status:401})});
  await assert.rejects(model.complete({messages:[],tools:[],maxTokens:10}),{code:"DOCUMENT_MODEL_AUTH"});
});

test("canonical numeric arguments work and exhausted reading/repair tools force final output",async()=>{
  let round=0;
  const source=new TextEncoder().encode("有少量文字的文件"),document=await extractDocumentText({filename:"test.txt",data:source});
  const script=[["inspect_document",{}],["read_document",{section:"all",limit:"12000"}],
  ];
  const model={async complete({tools}) {
    if(round===2){assert.deepEqual(tools,[]);return {message:{content:JSON.stringify({summary:"少量文字",keywords:["文字"],reading_issues:[]})},usage:{}};}
    const [name,args]=script[round++];
    return {message:{tool_calls:[{id:"step_"+round,type:"function",function:{name,arguments:JSON.stringify(args)}}]},usage:{}};
  }};
  const result=await generateDocumentMetadata({filename:"test.txt",source,document,model,budget:documentBudget(100)});
  assert.equal(result.usage.reparses,0);assert.equal(result.usage.rounds,3);
  let payload;
  const provider=createDocumentModel({env:{DASHSCOPE_API_KEY:"test"},fetchImpl:async(_,options)=>{
    payload=JSON.parse(options.body);return Response.json({choices:[{message:{content:"{}"},finish_reason:"stop"}]});
  }});
  await provider.complete({messages:[],tools:[],maxTokens:10});assert.equal(payload.tool_choice,"none");assert.equal(payload.tools,undefined);
});

test("score search never reads source, stores a mandatory review flag and cleans jobs",async()=>{
  let searches=0;
  const f=await setup({async search({messages}){
    searches++;assert(!JSON.stringify(messages).includes('CHANNEL-731'));
    if(searches===1){assert.match(messages[1].content,/你看/);return fixtureScoreIdentity();}
    assert.match(messages[1].content,/ほらね、/);assert.match(messages[1].content,/まつしたこう/);
    return fixtureScoreLyrics();
  },async complete(){assert.fail('score must not use the text workflow');}});
  await f.store.put('resources/'+f.id,{...f.resource,filename:'你看.pdf',category:'score',sha256:null,bytes:1000000000});
  const ticket=await f.service.start(actor,{version:f.version,conversation:f.version},async()=>actor);
  assert.equal(ticket.method,'score-search');assert.equal(ticket.chunks,undefined);
  await assert.rejects(f.service.finish({...actor,id:'other'},{version:f.version,id:ticket.id},async()=>actor),{code:'NOT_FOUND'});
  await Promise.all([f.service.finish(actor,{version:f.version,id:ticket.id},async()=>actor),f.service.finish(actor,{version:f.version,id:ticket.id},async()=>actor)]);
  const row=await f.repo.get(f.id);assert.equal(searches,2);assert.equal(row.summaryReviewRequired,true);assert.equal(row.summarySource,'web-search');
  assert.equal(row.generation.state,'complete');assert.equal(await f.store.get('document-jobs/'+f.version),null);
});
test("late score search cannot publish onto a replaced file",async()=>{
  let reached,proceed;const arrived=new Promise(r=>reached=r),gate=new Promise(r=>proceed=r);
  const f=await setup({async search(){reached();await gate;return fixtureScoreIdentity({matched:false});}});
  await f.store.put('resources/'+f.id,{...f.resource,filename:'旧曲.pdf',category:'score'});
  const ticket=await f.service.start(actor,{version:f.version,conversation:f.version},async()=>actor);
  const pending=f.service.finish(actor,{version:f.version,id:ticket.id},async()=>actor);await arrived;
  await f.repo.replace(f.id,f.resource.storageKey,{documentVersion:randomUUID(),storageKey:'archives/new.pdf',summary:''});
  proceed();await assert.rejects(pending,{code:'FILE_CHANGED'});assert.equal(await f.store.get('document-results/'+f.version),null);
});
test("score re-search preserves sourced lyrics on weaker results, manual edits on success, and prior result on failure",async()=>{
  let mode='found';
  const f=await setup({async search(){
    if(mode==='error')throw Object.assign(new Error('auth'),{code:'SCORE_SEARCH_AUTH'});
    return mode==='found'?fixtureScoreLyrics():fixtureScoreLyrics({lyrics_status:'missing',lyric_blocks:[],missing:'未找到正文'});
  }});
  await f.store.put('resources/'+f.id,{...f.resource,category:'score',scoreSearch:{originalTitle:'ほらね、',authorHint:'松下耕',confirmed:true}});
  let ticket=await f.service.start(actor,{version:f.version,conversation:f.version},async()=>actor);
  await f.service.finish(actor,{version:f.version,id:ticket.id},async()=>actor);
  const previous=await f.store.get('document-results/'+f.version);
  mode='missing';
  const retry={version:f.version,conversation:f.version,retryScoreSearch:true,scoreSearch:{originalTitle:'ほらね、',authorHint:'',confirmed:true}};
  ticket=await f.service.start(actor,retry,async()=>actor);
  const repeated=await f.service.start(actor,retry,async()=>actor);assert.equal(repeated.id,ticket.id);
  await assert.rejects(f.service.finish({...actor,id:'other'},{version:f.version,id:ticket.id},async()=>actor),{code:'NOT_FOUND'});
  const outcome=await f.service.finish(actor,{version:f.version,id:ticket.id},async()=>actor);
  assert.equal(outcome.retainedPrevious,true);assert.deepEqual(await f.store.get('document-results/'+f.version),previous);
  mode='error';ticket=await f.service.start(actor,retry,async()=>actor);
  await assert.rejects(f.service.finish(actor,{version:f.version,id:ticket.id},async()=>actor),{code:'SCORE_SEARCH_AUTH'});
  assert.deepEqual(await f.store.get('document-results/'+f.version),previous);
  const row=await f.repo.get(f.id);await f.repo.editSummary(f.id,{summary:'人工修正',revision:row.summaryRevision});
  mode='found';ticket=await f.service.start(actor,retry,async()=>actor);
  await f.service.finish(actor,{version:f.version,id:ticket.id},async()=>actor);
  assert.equal((await f.repo.get(f.id)).summary,'人工修正');
  assert.equal(await f.store.get('document-jobs/'+f.version),null);
  assert.equal(Object.hasOwn(await f.store.get('document-results/'+f.version),'usage'),false);
});
test("native score search requires actual search evidence and rejects truncated output",async()=>{
  let request;
  const model=createDocumentModel({env:{DASHSCOPE_API_KEY:'private-test-key'},fetchImpl:async(url,options)=>{
    request=JSON.parse(options.body);return new Response('data: '+JSON.stringify({output:{choices:[{message:{content:[{text:'{}'}]},finish_reason:'stop'}]},usage:{plugins:{search:{count:1}}}})+'\n\n',{headers:{'Content-Type':'text/event-stream'}});
  }});
  const result=await model.search({messages:[{role:'user',content:'曲名'}],maxTokens:100});assert.equal(result.message.content,'{}');
  assert.equal(request.parameters.enable_search,true);assert.equal(request.parameters.search_options.forced_search,true);
  assert.deepEqual(request.input.messages,[{role:'user',content:[{text:'曲名'}]}]);
  for(const choice of [{message:{content:[{text:'{}'}]},finish_reason:'stop'},{message:{content:[{text:'{}'}]},finish_reason:'length'}]){
    const noSearch=createDocumentModel({env:{DASHSCOPE_API_KEY:'test'},fetchImpl:async()=>Response.json({output:{choices:[choice]}})});
    await assert.rejects(noSearch.search({messages:[],maxTokens:10}),{code:choice.finish_reason==='length'?'DOCUMENT_MODEL_INVALID_OUTPUT':'DOCUMENT_SEARCH_UNCONFIRMED'});
  }
});

test('unconfirmed title mapping gets a bounded recovery attempt but invented evidence never becomes lyrics',async()=>{
  for(const result of [fixtureScoreIdentity({matched:false}),fixtureScoreIdentity({evidence_urls:['https://invented.example.test']})]) {
    let calls=0;const value=await generateScoreMetadata({filename:'南风.pdf',model:{async search(){calls++;return result;}}});
    assert.equal(calls,2);assert.equal(value.scoreSearchResult.status,'needs-identity');assert.equal(value.summaryReviewRequired,true);assert.deepEqual(value.keywords,[]);
  }
});

test('provider errors do not hang while cancelling a search stream', {timeout:1000}, async()=>{
  const stream=new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('data: {"code":"ProviderError"}\n\n'));},cancel(){return new Promise(()=>{});}});
  const model=createDocumentModel({env:{DASHSCOPE_API_KEY:'test'},fetchImpl:async()=>new Response(stream,{headers:{'Content-Type':'text/event-stream'}})});
  await assert.rejects(model.search({messages:[],maxTokens:10}),{code:'DOCUMENT_MODEL_UNAVAILABLE'});
});

test('a manually confirmed original title skips identification and performs only lyric search',async()=>{
  let calls=0;
  const value=await generateScoreMetadata({filename:'你看.pdf',scoreSearch:{originalTitle:'ほらね、',authorHint:'松下耕',confirmed:true},model:{async search({messages}){
    calls++;assert.match(messages[1].content,/ほらね、/);assert.match(messages[1].content,/松下耕/);
    assert.match(messages[1].content,/用户已在上传时核对/);assert(!messages[1].content.includes('你看.pdf'));assert(!messages[0].content.includes('本轮只确认作品'));
    return fixtureScoreLyrics();
  }}});
  assert.equal(calls,1);assert.equal(value.summaryReviewRequired,true);assert(value.keywords.includes('ほらね、'));
  assert.match(value.summary,/ほらね、/);
});

test('provider 429 retries only the rejected request and preserves the same tool history',async()=>{
  const bodies=[],waits=[];let attempts=0;
  const model=createDocumentModel({env:{DASHSCOPE_API_KEY:'test'},wait:async ms=>waits.push(ms),fetchImpl:async(_,options)=>{
    bodies.push(options.body);attempts++;if(attempts<3)return new Response('rate limited',{status:429,headers:{'Retry-After':'3'}});
    return Response.json({choices:[{message:{content:'{}'},finish_reason:'stop'}]});
  }});
  await model.complete({messages:[{role:'user',content:'already-read content'}],tools:[],maxTokens:100});
  assert.equal(attempts,3);assert.equal(new Set(bodies).size,1);assert.equal(waits.length,2);assert(waits[0]>=3000&&waits[1]>=8000);
  let calls=0;const other=createDocumentModel({env:{DASHSCOPE_API_KEY:'test'},wait:async()=>assert.fail('no wait for unknown errors'),fetchImpl:async()=>{calls++;return new Response('unavailable',{status:503});}});
  await assert.rejects(other.complete({messages:[],tools:[],maxTokens:10}),{code:'DOCUMENT_MODEL_UNAVAILABLE'});assert.equal(calls,1);
});

test('stored originals regenerate without browser delivery, preserve manual edits, and reject changed bytes',async()=>{
  let reads=0,corrupt=false,last;
  const f=await setup(fixtureDocumentModel(),async()=>{reads++;last=Uint8Array.from(f.data);if(corrupt)last[0]^=1;return last;});
  await f.store.put('resources/'+f.id,{...f.resource,storageProvider:'cos'});
  const ticket=await deliver(f);await f.service.finish(actor,{version:f.version,id:ticket.id},async()=>actor);
  const before=await f.repo.get(f.id);await f.repo.editSummary(f.id,{summary:'人工摘要不覆盖',revision:before.summaryRevision});
  await f.repo.editKeyword(f.id,{value:'人工关键词'});
  await f.service.refreshStored(actor,{version:f.version},async()=>actor);
  assert.equal(reads,1);assert(last.every(b=>b===0));
  const updated=await f.repo.get(f.id);assert.equal(updated.summary,'人工摘要不覆盖');assert(updated.keywords.includes('人工关键词'));
  const saved=await f.store.get('document-results/'+f.version);corrupt=true;
  await assert.rejects(f.service.refreshStored(actor,{version:f.version},async()=>actor),{code:'DOCUMENT_SOURCE_MISMATCH'});
  assert.deepEqual(await f.store.get('document-results/'+f.version),saved);assert.equal(await f.store.get('document-jobs/'+f.version),null);
});
