import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdtemp, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {pathToFileURL} from "node:url";

const root=process.cwd(), base="http://127.0.0.1:4174";
const temp=await mkdtemp(path.join(tmpdir(),"choir-search-"));
const fixture=path.join(temp,"provider.mjs");
await writeFile(fixture,`
const actual=globalThis.fetch;
globalThis.fetch=(input,options)=>{
  if(String(input)!=="https://api.deepseek.com/chat/completions") return actual(input,options);
  const {阶段,turns,observations}=JSON.parse(JSON.parse(options.body).messages.at(-1).content);
  const output=阶段==="整理检索结果"?{items:[{id:"demo-plan",quote:"音乐会筹备清单",tentative:false}],missing:[]}
    : turns.length===1&&turns[0].includes("补充") ? (observations.filter(o=>o.action?.kind==="search").length<2
      ? {kind:"search",terms:["音乐会筹备清单"]} : {kind:"clarify",question:"找音乐会筹备清单吗？"})
    : observations.length ? {kind:"compose"} : {kind:"search",terms:["音乐会筹备清单"]};
  return Promise.resolve(Response.json({choices:[{message:{content:JSON.stringify(output)}}]}));
};
`);
const server=spawn(process.execPath,[path.join(root,"node_modules/next/dist/bin/next"),"dev","--webpack","--hostname","127.0.0.1","--port","4174"],{
  cwd:path.join(root,"apps/workspace"), env:{...process.env,NODE_ENV:"development",CHOIR_TEST_BUILD:"1",
    NEXT_TELEMETRY_DISABLED:"1",LOCAL_REVIEW:"true",CHOIR_STORAGE:"local",CHOIR_LOCAL_DATA:path.join(temp,"index"),
    BETTER_AUTH_SECRET:"isolated-search-test-secret-01234567890123456789",BETTER_AUTH_URL:base,
    SEARCH_AGENT_DEEPSEEK_KEY:"fixture-only",NODE_OPTIONS:`--import=${pathToFileURL(fixture)}`},
  stdio:["ignore","pipe","pipe"],
});
let logs="";
server.stdout.on("data",x=>{logs+=x;});
server.stderr.on("data",x=>{logs+=x;});
const post=(url, cookie, data, origin=base)=>fetch(base+url,{method:"POST",headers:{Origin:origin,
  "Content-Type":"application/json",...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(data)});
const result=async(response)=>{
  assert.equal(response.status,200);
  assert.match(response.headers.get("content-type"),/application\/x-ndjson/);
  const events=(await response.text()).trim().split("\n").map(JSON.parse);
  assert.ok(events.some(x=>x.type==="progress"));
  assert.equal(events.at(-1).type,"result");
  return events.at(-1);
};
try {
  let ready=false;
  for(let i=0;i<60&&!ready&&server.exitCode===null;i++){
    try{ready=(await fetch(base+"/login",{signal:AbortSignal.timeout(2000)})).ok;}catch{}
    if(!ready) await new Promise(r=>setTimeout(r,400));
  }
  assert.ok(ready,"Next test server did not start");
  assert.equal((await post("/api/search-agent",null,{query:"找文件"})).status,401);
  const review=await post("/api/review",null,{});
  assert.equal(review.status,200);
  const cookie=review.headers.get("set-cookie").split(";")[0];
  const html=await (await fetch(base+"/library",{headers:{Cookie:cookie}})).text();
  assert.match(html,/智能搜索/);
  assert.equal((await post("/api/search-agent",cookie,{query:"找文件"},"https://example.org")).status,403);
  const first=await result(await post("/api/search-agent",cookie,{query:"我需要补充查找的线索"}));
  assert.equal(first.status,"needs_input");
  assert.ok(first.resumeId && !first.checkpoint);
  const other=await post("/api/review",null,{});
  const otherCookie=other.headers.get("set-cookie").split(";")[0];
  assert.equal((await post("/api/search-agent",otherCookie,{query:"继续",resumeId:first.resumeId})).status,410);
  const final=await result(await post("/api/search-agent",cookie,{query:"对，找音乐会筹备清单",resumeId:first.resumeId}));
  assert.equal(final.status,"completed");
  assert.deepEqual(final.items.map(i=>i.id),["demo-plan"]);
  console.log("Search agent HTTP smoke passed: entry, authorization, origin, progress, clarification, resume isolation and results.");
} catch(error) {
  console.error(logs.slice(-4000));
  throw error;
} finally {
  if(server.exitCode===null && server.signalCode===null) {
    const done=new Promise(resolve=>server.once("exit",resolve));
    server.kill();
    await done;
  }
  await rm(temp,{recursive:true,force:true});
}
