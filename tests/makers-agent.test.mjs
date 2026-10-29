import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {randomUUID,createHash} from "node:crypto";
import {makersAgentContext,makersResources,readMakersChunk,requireMakersOfficer} from "../apps/workspace/lib/makers-agent.mjs";
import {importAgent} from "./helpers/import-agent.mjs";
import {fixtureDocumentModel} from "./helpers/document-model.mjs";

test("Makers parsed headers/body and context.env run the production handler through saved metadata",async()=>{
  const directory=await mkdtemp(path.join(tmpdir(),"makers-context-")),originalFetch=globalThis.fetch;
  try {
    const env={NODE_ENV:"production",CHOIR_STORAGE:"local",CHOIR_LOCAL_DATA:directory,BETTER_AUTH_SECRET:randomUUID()+randomUUID(),
      BETTER_AUTH_URL:"http://127.0.0.1:4184",DASHSCOPE_API_KEY:"context-only-key",CHOIR_AGENT_CHANNEL_PROBE:"1"};
    // Local storage is intentionally test-only, while the HTTPS URL/origin use production semantics.
    env.NODE_ENV="test";
    const resources=makersResources(env),account=await resources.identity.provision({username:"contexttest",email:"context@example.test",name:"Test",password:"Isolated-password-123!",department:"operations",validUntil:"2099-01-01",admin:true});
    const token=await resources.identity.login("contexttest","Isolated-password-123!");
    const version=randomUUID(),id=randomUUID(),data=Buffer.from("CHANNEL-731，活动日期10月29日。"),sha256=createHash("sha256").update(data).digest("hex");
    await resources.repo.reserve({id,filename:"test.txt",bytes:data.length,department:"all",documentVersion:version,sha256,storageKey:"archives/source",updated:new Date().toISOString(),generationInitial:{state:"waiting_file"}});
    await resources.repo.publish(id,account.id);await resources.store.put("operations/"+version,{type:"cos-upload",resourceId:id,publishedKey:"archives/source",sha256});
    const protocol=fixtureDocumentModel();
    globalThis.fetch=async(url,options)=>{
      assert.equal(url,"https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions");
      assert.equal(options.headers.Authorization,"Bearer context-only-key");
      const body=JSON.parse(options.body),reply=await protocol.complete(body);
      return Response.json({choices:[{message:reply.message,finish_reason:"stop"}],usage:reply.usage});
    };
    const generation=await importAgent("document-generation"),probe=await importAgent("document-channel");
    const productionRequest={url:"https://workspace.ghowlchoir.top/document-generation",method:"POST",headers:{host:"workspace.ghowlchoir.top",origin:"https://workspace.ghowlchoir.top","content-type":"application/json"},body:{}};
    assert.equal((await generation.onRequest({env:{...env,NODE_ENV:"production",BETTER_AUTH_URL:"https://workspace.ghowlchoir.top"},request:productionRequest})).status,401);
    const proxyRequest={...productionRequest,headers:{...productionRequest.headers,host:"internal-agent-gateway:9000"}};
    assert.equal((await generation.onRequest({env:{...env,NODE_ENV:"production",BETTER_AUTH_URL:"https://workspace.ghowlchoir.top"},request:proxyRequest})).status,401);
    assert.equal((await probe.onRequest({env:{...env,NODE_ENV:"production",BETTER_AUTH_URL:"https://workspace.ghowlchoir.top"},request:proxyRequest})).status,401);
    const proxiedActor=await requireMakersOfficer(new Request(env.BETTER_AUTH_URL+"/document-generation",{headers:{host:"internal-agent-gateway:9000",cookie:"choir-session="+token}}),env);
    assert.equal(proxiedActor.id,account.id);
    for(const target of ["https://preview.edgeone.dev/document-generation","https://attacker.example/document-generation"]) {
      const rejected=await generation.onRequest({env:{...env,NODE_ENV:"production",BETTER_AUTH_URL:"https://workspace.ghowlchoir.top"},request:{...productionRequest,url:target,
        headers:{...productionRequest.headers,host:"workspace.ghowlchoir.top","x-forwarded-host":"workspace.ghowlchoir.top"}}});
      assert.equal(rejected.status,404);
      const publicError=await rejected.json();assert.equal(publicError.code,"NOT_FOUND");assert.equal(publicError.diagnostic,undefined);
    }
    async function call(handler,action,body={},ticket,loggedIn=true){
      const url=new URL(env.BETTER_AUTH_URL+"/document-generation");url.searchParams.set("action",action);url.searchParams.set("version",version);
      if(ticket){url.searchParams.set("id",ticket);url.searchParams.set("index","0");}
      return handler.onRequest({env:{...env},request:{url:url.href,method:"POST",headers:{host:url.host,origin:url.origin,"content-type":"application/json","makers-conversation-id":version,...(loggedIn?{cookie:"choir-session="+token}:{})},body}});
    }
    assert.equal((await call(generation,"start",{},undefined,false)).status,401);
    assert.equal((await call(probe,"start",{},undefined,false)).status,401);
    const response=await call(generation,"start");assert.equal(response.status,200);const ticket=await response.json();
    assert.equal((await call(generation,"chunk",{data:data.toString("base64")},ticket.id)).status,200);
    const finished=await call(generation,"finish",{},ticket.id);assert.equal(finished.status,200);
    assert.equal((await resources.repo.get(id)).generation.state,"complete");assert.equal(protocol.requests,3);
    assert.equal(await resources.store.get("document-jobs/"+version),null);
  }finally{globalThis.fetch=originalFetch;await rm(directory,{recursive:true,force:true});}
});

test("Blob accepts deployment credentials supplied only through the Agent environment",()=>{
  assert.doesNotThrow(()=>makersResources({NODE_ENV:"production",CHOIR_STORAGE:"makers",BETTER_AUTH_SECRET:randomUUID()+randomUUID(),PAGES_PROJECT_ID:"context-project",PAGES_BLOB_DEPLOY_CREDENTIAL:"context-credential"}));
});

test("chunk codec preserves every byte, rejects malformed and oversized data, and retains Web compatibility",async()=>{
  const bytes=Uint8Array.from({length:512*1024},(_,i)=>i%256);
  const packet={data:Buffer.from(bytes).toString("base64")};
  const {request}=makersAgentContext({env:{BETTER_AUTH_URL:"https://workspace.ghowlchoir.top"},request:{url:"/document-generation?action=chunk",method:"POST",headers:{Host:"workspace.ghowlchoir.top","Content-Type":"application/json"},body:packet}});
  assert.deepEqual(Uint8Array.from(await readMakersChunk(request)),bytes);
  const hybrid=makersAgentContext({request:{url:"https://workspace.ghowlchoir.top/document-generation",method:"POST",headers:new Headers({"Content-Type":"application/json"}),body:packet}});
  assert.deepEqual(Uint8Array.from(await readMakersChunk(hybrid.request)),bytes);
  const web=new Request("https://workspace.ghowlchoir.top/document-generation",{method:"POST",headers:{"Content-Type":"application/octet-stream"},body:bytes});
  assert.equal(makersAgentContext({request:web}).request,web);assert.deepEqual(await readMakersChunk(web),bytes);
  for(const data of ["!invalid!","Zh==",Buffer.alloc(512*1024+1).toString("base64")]){
    await assert.rejects(readMakersChunk(new Request("https://test.test",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({data})})),{code:"INVALID_INPUT"});
  }
});

test("relative Agent URLs retain their actual host instead of adopting the configured workspace domain",async()=>{
  const env={NODE_ENV:"production",BETTER_AUTH_URL:"https://workspace.ghowlchoir.top"};
  const {request}=makersAgentContext({env,request:{url:"/document-generation?action=start",method:"POST",headers:{host:"preview.edgeone.dev",origin:env.BETTER_AUTH_URL,"content-type":"application/json"},body:{}}});
  assert.equal(new URL(request.url).host,"preview.edgeone.dev");
  await assert.rejects(requireMakersOfficer(request,env),{code:"NOT_FOUND",diagnostic:"DOCUMENT_AGENT_HOST_REJECTED"});
});
