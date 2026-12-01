// Runs only on explicit invocation; sends synthetic queries to the configured model.
import { readFileSync } from "node:fs";
import { searchAgent } from "../apps/workspace/lib/search-agent/graph.mjs";
import { searchAgentProvider } from "../apps/workspace/lib/search-agent/provider.mjs";
import { searchResources } from "../apps/workspace/lib/library-search.mjs";

const doc=readFileSync(new URL("../docs/SEARCH_AGENT_EVAL_CASES.md",import.meta.url),"utf8");
const resources=[...doc.matchAll(/^### (F\d+)｜([^\n]+)\n\n摘要：([^\n]+)\n\n关键词：([^\n]+)/gm)]
  .map(([,id,filename,summary,keywords])=>({id,filename,summary,keywords:keywords.split("、")}));
const cases=doc.split("## 评测任务")[1].trim().split("\n").slice(2).filter(line=>line.startsWith("|"))
  .map(line=>line.split("|").slice(1,4).map(x=>x.trim()));
const gold=[
  ["F13"],["F15"],["F16"],["F17","F18"],["F17"],["F01","F02"],["F07"],["F09"],["F09"],["F04"],
  ["F11"],[],[],["F14"],["F20"],["F21"],["F23"],[],["F26"],["F25","F26"],["F27"],["F30"]
];
if(resources.length!==30||cases.length!==gold.length) throw new Error("评测题与标注数量不一致");
const pick=process.argv[2];
if(pick && !/^(?:[1-9]|1\d|2[0-2])$/.test(pick)) throw new Error("请指定 1–22 的题号");
const allowBridge = process.env.SEARCH_AGENT_BRIDGE === "1";
const model=searchAgentProvider();
if(!model) throw new Error("请提供 DASHSCOPE_API_KEY 或 SEARCH_AGENT_DEEPSEEK_KEY");
const byId=new Map(resources.map(row=>[row.id,row]));
for(const [i,[name,query]] of cases.entries()) {
  if(pick && Number(pick)!==i+1) continue;
  const expected=gold[i], start=Date.now();
  let webCalls=0, modelCalls=0;
  const modelErrors=[], trace=[];
  const provider={async model(stage,context,signal){
    modelCalls++;
    try {
      const output=await model.model(stage,context,signal);
      trace.push({stage,observed:context.observations.map(o=>({number:o.number,action:o.action,status:o.status,ids:(o.files??[]).map(r=>r.id)})),
        output});
      return output;
    }
    catch (error) {
      const code=error?.code;
      modelErrors.push({stage,code:typeof code==="string"&&/^[A-Z_]+$/.test(code)?code:error instanceof SyntaxError?"INVALID_JSON":"MODEL_REQUEST_FAILED"});
      throw error;
    }
  },async web(){
    webCalls++;
    if(i===12) throw new Error("Fixture search failure");
    if(i===7) return [{url:"https://example.org/scarborough-fair",title:"Scarborough Fair",snippet:"An English folk song with the refrain parsley, sage, rosemary and thyme."}];
    if(i===21) return [{url:"https://example.org/belle",title:"Belle",snippet:"Opening song from Beauty and the Beast, featuring Belle walking through a village as residents sing."}];
    return [];
  }};
  const result=await searchAgent({resources,query,allowBridge,allowWeb:[7,12,21].includes(i),provider,verifyResource:id=>byId.get(id)});
  const matched=result.items.filter(x=>!x.tentative).map(x=>x.id);
  const exact=expected.every(x=>matched.includes(x))&&matched.every(x=>expected.includes(x));
  // These branches require qualitative review, not a fabricated pass/fail.
  const needsReview=[11,12,17].includes(i)||["needs_input","failed"].includes(result.status);
  console.log(JSON.stringify({case:i+1,name,allowBridge,status:result.status,code:result.code,expected,
    staticIds:searchResources(resources,query).map(r=>r.resource.id),matched,
    tentative:result.items.filter(x=>x.tentative).map(x=>x.id),missing:result.missing,question:result.question,
    exact:needsReview?null:exact,webCalls,modelCalls,modelErrors,trace,ms:Date.now()-start}));
}
