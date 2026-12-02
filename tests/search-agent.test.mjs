import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {searchResources} from "../apps/workspace/lib/library-search.mjs";
import {searchAgent} from "../apps/workspace/lib/search-agent/graph.mjs";
import {deepSeekProvider, searchAgentProvider} from "../apps/workspace/lib/search-agent/provider.mjs";

const doc=readFileSync(new URL("../docs/SEARCH_AGENT_EVAL_CASES.md",import.meta.url),"utf8");
const resources=[...doc.matchAll(/^### (F\d+)｜([^\n]+)\n\n摘要：([^\n]+)\n\n关键词：([^\n]+)/gm)]
  .map(([,id,filename,summary,keywords])=>({id,filename,summary,keywords:keywords.split("、")}));
const byId=new Map(resources.map(row=>[row.id,row]));
const search=(...terms)=>({kind:"search",terms,all:true});
const compose={kind:"compose"};
const draft=(id,quote,extra={})=>({items:[{id,quote,tentative:false,...extra}],missing:[]});
async function run(query, decisions, final, overrides={}) {
  const queue=[...decisions], trace=[];
  const model=async(stage,ctx)=>{
    if(stage==="compose") return typeof final==="function"?final(ctx):final;
    assert.ok(queue.length,"Unexpected decision");
    const next=queue.shift(); return typeof next==="function"?next(ctx):next;
  };
  const result=await searchAgent({resources,query,provider:{model,web:overrides.web},verifyResource:id=>byId.get(id),
    onProgress:event=>trace.push(event.phase),...overrides, ...(!overrides.provider?{provider:{model,web:overrides.web}}:{})});
  assert.equal(queue.length,0);
  return {result,trace};
}

test("30 fixtures and five direct static baselines",()=>{
  assert.equal(resources.length,30);
  for(const [query,ids] of [["排练签到表.xlsx",["F13"]],["重复核销",["F15"]],["新生声部名单",["F16"]],
    ["曲谱目录",["F17","F18"]],["秋季曲谱目录",["F17"]]])
    assert.deepEqual(searchResources(resources,query).map(r=>r.resource.id),ids);
});
test("summary observations supply a new venue clue for a subsequent ReAct search",async()=>{
  const {result,trace}=await run("下雨改室内那次设备从蓝门走，找摆放图",[
    search("露天","改场"),
    ctx=>{
      assert.ok(ctx.observations.at(-1).files.some(r=>r.id==="F05" && r.summary.includes("蓝门")));
      return search("蓝门","场地简称");
    },
    ctx=>{
      assert.ok(ctx.observations.at(-1).files.some(r=>r.id==="F06" && r.summary.includes("北区学生活动中心")));
      return search("北区学生活动中心","设备布置");
    },compose
  ],ctx=>{
    const hits=ctx.observations.at(-1).files;
    assert.ok(hits.some(r=>r.id==="F07"));
    // A reference to a venue in a negative sentence can still be a lexical hit.
    assert.ok(hits.some(r=>r.id==="F08" && r.summary.includes("也不适用于北区")));
    return draft("F07","合唱台、键盘电源");
  });
  assert.equal(result.status,"completed");
  assert.deepEqual(result.items.map(i=>i.id),["F07"]);
  assert.equal(trace.filter(p=>p==="查找资料索引").length,4);
});
test("web inspiration requires opt-in and verified internal evidence",async()=>{
  const {result}=await run("九月迎新那首提到香草的英语民歌，找清唱总谱",[
    {kind:"web",query:"English folk song parsley sage lyrics title"},
    ctx=>{
      assert.equal(ctx.observations.at(-1).sources[0].title,"Scarborough Fair");
      return search("Scarborough Fair","九月迎新","清唱");
    },compose
  ],draft("F09","Scarborough Fair",{sourceIds:["web-1-0"]}),{
    allowWeb:true,web:async()=>[{url:"https://example.org/song",title:"Scarborough Fair",snippet:"parsley sage"}]
  });
  assert.equal(result.items[0].id,"F09");
  assert.equal(result.items[0].sources[0].url,"https://example.org/song");
  const blocked=await run("找一份总谱",[{kind:"web",query:"English folk song"},compose],{items:[],missing:[]},
    {web:()=>assert.fail("outbound call without consent")});
  assert.equal(blocked.result.status,"partial");
});
test("clarification continues with prior observations and does not repeat tools",async()=>{
  const first=await run("找蓝门的布置图",[search("蓝门"),{kind:"clarify",question:"是雨天改场吗？"}]);
  assert.equal(first.result.status,"needs_input");
  const {result}=await run("对，是雨天临时改场",[
    ctx=>{assert.equal(ctx.turns.length,2);assert.equal(ctx.observations.length,3);return search("北区学生活动中心","设备布置");},compose
  ],draft("F07","键盘电源"),{previous:first.result.checkpoint});
  assert.equal(result.status,"completed");
  assert.equal(result.items[0].id,"F07");
});
test("unseen IDs, invented snippets, forged citations and changed metadata do not pass verification",async()=>{
  const {result}=await run("找两份曲谱目录",[search("曲谱目录"),compose],{
    items:[
      {id:"F09",quote:"清唱编配",tentative:false},
      {id:"F17",quote:"原文中不存在的证据",tentative:false},
      {id:"F17",quote:"曲谱目录",sourceIds:["forged"],tentative:false},
      {id:"F18",quote:"曲谱目录",tentative:false}
    ],missing:[]
  },{verifyResource:id=>id==="F18"?{...byId.get(id),summary:"修改后的摘要"}:byId.get(id)});
  assert.equal(result.status,"partial");
  assert.deepEqual(result.items,[]);
});
test("duplicate action cannot spend decisions indefinitely",async()=>{
  const a=search("没有此线索");
  const {result}=await run("找资料",[a,a,a],{items:[],missing:[]});
  assert.equal(result.status,"partial");
});
test("DeepSeek adapter sends bounded JSON to fixed service endpoints",async()=>{
  const seen=[];
  const provider=deepSeekProvider({SEARCH_AGENT_DEEPSEEK_KEY:"test"},async (url,options)=>{
    const body=JSON.parse(options.body);
    seen.push([url,body]);
    return Response.json(url.endsWith("/search")?{results:[]}:{choices:[{message:{content:'{"kind":"compose"}'}}]});
  });
  const signal=AbortSignal.timeout(1000);
  assert.deepEqual(await provider.model("decide",{turns:["找文件"]},signal),compose);
  assert.deepEqual(await provider.web("public topic",signal),[]);
  assert.equal(seen[0][1].response_format.type,"json_object");
  assert.deepEqual(seen[1],["https://api.deepseek.com/v1/tools/search",{query:"public topic",count:5,need_content:false}]);
});

test("search reuses the summary model and keeps web credentials separate",async()=>{
  const calls=[];
  const provider=searchAgentProvider({DASHSCOPE_API_KEY:"summary-key",CHOIR_DOCUMENT_MODEL:"summary-model",TAVILY_API_KEY:"web-key"},async (url,options)=>{
    calls.push({url,auth:options.headers.Authorization,body:JSON.parse(options.body)});
    return Response.json(url.includes("tavily.com")?
      {results:[{url:"https://example.org/source",title:"Source",content:"Public clue"}]}:
      {choices:[{message:{content:'{"kind":"compose"}'}}]});
  });
  const signal=AbortSignal.timeout(1000);
  assert.deepEqual(await provider.model("decide",{turns:["内部描述"]},signal),compose);
  assert.equal((await provider.web("public clue",signal))[0].snippet,"Public clue");
  assert.match(calls[0].url,/^https:\/\/dashscope\.aliyuncs\.com\//);
  assert.equal(calls[0].auth,"Bearer summary-key");
  assert.equal(calls[0].body.model,"summary-model");
  assert.equal(calls[1].auth,"Bearer web-key");
  assert.equal(calls[1].body.query,"public clue");
  assert.doesNotMatch(JSON.stringify(calls[1]),/内部描述|summary-key/);
  assert.equal(searchAgentProvider({}),null);
});

test("Bailian search uses the replacement model for the default and retiring overrides",async()=>{
  for(const overrides of [{}, {CHOIR_DOCUMENT_MODEL:"qwen3.5-flash"}, {SEARCH_AGENT_MODEL:"qwen3.5-flash-2026-02-23"}]) {
    const provider=searchAgentProvider({DASHSCOPE_API_KEY:"summary-key",TAVILY_API_KEY:"web-key",...overrides},async (_url,options)=>{
      assert.equal(JSON.parse(options.body).model,"qwen3.8-flash");
      return Response.json({choices:[{message:{content:'{"kind":"compose"}'}}]});
    });
    assert.deepEqual(await provider.model("decide",{turns:["找排练资料"]},AbortSignal.timeout(1000)),compose);
  }
});

test("direct queries return verified static hits without a model decision",async()=>{
  for(const [query,expected] of [["重复核销",["F15"]],["曲谱目录",["F17","F18"]]]) {
    const result=await searchAgent({resources,query,provider:{model:()=>assert.fail("literal hits must not be expanded")},
      verifyResource:id=>byId.get(id)});
    assert.equal(result.status,"completed");
    assert.deepEqual(result.items.map(i=>i.id),expected);
  }
});
test("a missing original query is searched again before asking the user",async()=>{
  const {result}=await run("雨天那次的图",[
    {kind:"clarify",question:"哪一年？"},
    ctx=>{assert.match(ctx.nextStep,/内部查询/);return search("蓝门","布置");},
    compose
  ],draft("F07","键盘电源"));
  assert.equal(result.items[0].id,"F07");
});

test("an explicit MIDI-only requirement cannot return MP3 as confirmed",async()=>{
  const {result}=await run("必须是可编辑的 MIDI，找夜航男低声部",[
    search("夜航"),compose
  ],draft("F23","练习录音"));
  assert.deepEqual(result.items,[]);
  assert.equal(result.status,"partial");
});

test("bridging uses a sourced clue to recover the requested fault record",async()=>{
  const branch={sourceId:"F19",quote:"巡演首站设在东校区小剧场",clue:"首站",anchor:"键盘"};
  const {result}=await run("找晨光那次键盘出问题的故障记录，校区可能记混了",[
    search("晨光巡演","交接"),
    {kind:"bridge",branches:[branch,{...branch,clue:"东校区"}]},
    ctx=>{
      const branches=ctx.observations.filter(o=>o.action?.bridge);
      assert.equal(branches.length,2);
      assert.ok(branches[0].files.some(f=>f.id==="F14"));
      assert.equal(ctx.bridgeAvailable,false);
      return {kind:"bridge",branches:[branch]};
    },
    ctx=>{assert.equal(ctx.observations.filter(o=>o.action?.bridge).length,2);return compose;}
  ],draft("F14","舞台返听的第三路"));
  assert.equal(result.items[0]?.id,"F14");
});

test("bridge rejects invented quotes and accepts a quoted public clue for internal lookup",async()=>{
  const branch={sourceId:"web-1-0",quote:"公开别名 Scarborough",clue:"Scarborough",anchor:"Fair"};
  const {result}=await run("帮我找记得是几种香草的那首曲子",[
    {kind:"web",query:"folk song herbs"},
    {kind:"bridge",branches:[{...branch,quote:"编造的 Scarborough"}]},
    ctx=>{assert.equal(ctx.bridgeAvailable,true);return {kind:"bridge",branches:[branch]};},
    ctx=>{assert.equal(ctx.observations.at(-1).action.bridge.sourceId,branch.sourceId);return compose;}
  ],{items:[],missing:[]},{allowWeb:true,web:async()=>[{url:"https://example.org/music",title:branch.quote,snippet:""}]});
  assert.notEqual(result.status,"failed");
});
