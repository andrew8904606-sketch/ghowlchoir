import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { searchResources } from "../library-search.mjs";
import { fingerprint, projectResource, retrieve } from "./retrieval.mjs";

const State=Annotation.Root({ run:Annotation() });
const clean=(value,max)=>typeof value==="string" ? value.trim().slice(0,max) : "";
const list=(value,max)=>Array.isArray(value)?value.slice(0,max):[];
const unique=items=>[...new Set(items)];
const usableUrl=value=>{
  try {const url=new URL(value);return ["https:","http:"].includes(url.protocol)&&!url.username&&!url.password?url.href:"";}catch{return "";}
};
const fields=row=>[row.filename,row.summary,...row.keywords];
function interpret(value, run) {
  if(!value || typeof value!=="object" || !Array.isArray(value.goals)) return run.intent;
  const strings=items=>unique(list(items,8).map(x=>clean(x,180)).filter(Boolean));
  const goals=strings(value.goals);
  if(!goals.length) return run.intent;
  return {goals,hard:strings(value.hard),uncertain:strings(value.uncertain),
    hypotheses:list(value.hypotheses,8).flatMap(h=>{
      const condition=clean(h?.condition,180);
      const observations=unique(list(h?.observations,6)).filter(n=>Number.isInteger(n)&&n>0&&n<=run.observations.length);
      return condition?[{condition,observations}]:[];
    })};
}

function action(value) {
  if(value?.kind==="search") {
    if(value.format != null && !/^[a-z0-9]{1,10}$/.test(value.format)) return null;
    const terms=unique(list(value.terms,6).map(t=>clean(t,100)).filter(t=>/[\p{L}\p{N}]/u.test(t)));
    if(terms.length) return {kind:"search",terms,fuzzy:value.fuzzy===true,all:value.all===true,
      format:/^[a-z0-9]{1,10}$/.test(value.format??"")?value.format:undefined};
  }
  if(value?.kind==="bridge") return {kind:"bridge",branches:list(value.branches,2)};
  if(value?.kind==="inspect") {
    const ids=unique(list(value.ids,6).map(id=>clean(id,100)).filter(Boolean));
    if(ids.length) return {kind:"inspect",ids};
  }
  if(value?.kind==="web") {
    const query=clean(value.query,160);
    if(query) return {kind:"web",query};
  }
  if(value?.kind==="clarify") {
    const question=clean(value.question,250);
    if(question) return {kind:"clarify",question};
  }
  if(value?.kind==="compose") return {kind:"compose"};
  return null;
}
// Each branch searches the index for a clue quoted from an observed source.
function bridgeSearches(branches, observations) {
  const sources = new Map();
  for (const observation of observations) {
    for (const row of observation.files ?? []) sources.set(row.id, fields(row));
    for (const source of observation.sources ?? []) sources.set(source.id, [source.title, source.snippet]);
  }
  const searches = [];
  for (const branch of branches) {
    const quote = clean(branch?.quote, 200);
    const clue = clean(branch?.clue, 100);
    const anchor = clean(branch?.anchor, 100);
    if (!clue || !anchor || clue === anchor || !quote.includes(clue)) continue;
    if (!sources.get(branch.sourceId)?.some(field => field.includes(quote))) continue;
    const terms = [clue, anchor].sort();
    if (searches.some(search => JSON.stringify(search.terms) === JSON.stringify(terms))) continue;
    searches.push({kind:"search", terms, all:true, bridge:{sourceId:branch.sourceId, quote, clue}});
  }
  return searches;
}
function externalQueryAllowed(query, rows, turns) {
  // An explicit opt-in is still required. This guard catches obvious internal data;
  // it is not a classifier for all possible confidential information.
  const comparable=value=>value.normalize("NFKC").toLowerCase().replace(/\s+/g,"");
  const text=comparable(query);
  return !/[\r\n@]|https?:|(?:[A-Za-z]:)?[\\/]|\b1\d{10}\b/i.test(query)
    && !turns.some(t=>t.length>=12 && text.includes(comparable(t)))
    && !rows.some(r=>{
      const stem=comparable(r.filename.replace(/\.[^.]+$/,""));
      return (stem.length>=3 && text.includes(stem))
        || (r.summary.length>=12 && comparable(r.summary).includes(text) && text.length>=12);
    });
}
const phase={decide:"分析线索",internal:"查找资料索引",external:"查找公开线索",compose:"整理候选",verify:"核验文件和引用",clarify:"等待补充"};

export async function searchAgent({resources, query, previous=null, allowWeb=false, allowBridge=true, provider, verifyResource,
  onProgress=(_event)=>{}, signal=AbortSignal.timeout(55000)}) {
  const rows=resources.map(projectResource);
  const byId=new Map(rows.map(row=>[row.id,row]));
  const state={
    turns:[...(previous?.turns??[]),query], observations:[...(previous?.observations??[])],
    attempted:[...(previous?.attempted??[])], rounds:previous?.rounds??0, webCalls:previous?.webCalls??0,
    clarifications:previous?.clarifications??0, degraded:previous?.degraded??false,
    next:"decide", intent:null, action:null, draft:null, result:null
  };
  const report=name=>onProgress({phase:phase[name]});
  const update=(run, patch)=>({run:{...run,...patch}});
  const context=run=>{
    let remaining=21000;
    const observations=[];
    for (const o of [...run.observations].reverse()) {
      const size=JSON.stringify(o).length;
      if(size>remaining) break;
      observations.unshift(o); remaining-=size;
    }
    return {bridgeAvailable:allowBridge && observations.some(o=>o.files?.length || o.sources?.length) && !run.observations.some(o=>o.action?.bridge),turns:run.turns,intent:run.intent,observations,omittedObservations:run.observations.length-observations.length,
      webAvailable:allowWeb && Boolean(provider.web) && run.webCalls<3, remainingDecisions:Math.max(0,10-run.rounds),
      nextStep:run.feedback || (run.observations.at(-1)?.sources
        ? "把外部候选名称转为内部查询，不要请用户确认你能自己验证的候选。"
        : run.observations.at(-1)?.files?.length
          ? "检查这些文件是否满足需求；不足时从摘要提取桥接词继续查找，满足则整理返回。"
          : "用用户已有的可靠线索进行内部查找。没有命中就拆短词、去掉软条件、模糊或联网扩展后再查。")};
  };
  const fail=(run,code)=>update(run,{result:{status:"failed",code,items:[],missing:[]}});
  const observe=(run,o)=>update(run,{observations:[...run.observations,{number:run.observations.length+1,...o}],degraded:run.degraded||o.status==="error"});
  const graph=new StateGraph(State)
    .addNode("seed",({run})=>{
      report("internal");
      const direct=searchResources(rows,query);
      const found=direct.length ? {rows:direct.slice(0,12).map(r=>r.resource),total:direct.length}
        : retrieve(rows,[query]);
      const next=observe(run,{action:{kind:"search",terms:[query]},status:found.total?"ok":"empty",
        total:found.total,truncated:found.rows.length<found.total,files:found.rows});
      // A literal filename/keyword query is already solved without semantic expansion.
      if(!previous && direct.length && query.length<=100 && !/[,，。？！?！]/.test(query)) {
        return update(next.run,{next:"verify",draft:{items:found.rows.map(row=>({
          id:row.id,quote:(fields(row).find(v=>v.includes(query))||row.filename).slice(0,200),
          reason:"文件名或关键词直接匹配。",tentative:false
        })),missing:found.rows.length<found.total?["还有更多匹配资料，请使用普通搜索查看。"]:[]}});
      }
      return update(next.run,{next:"decide"});
    })
    .addNode("decide",async ({run})=>{
      if(signal.aborted) return fail(run,"SEARCH_AGENT_TIMEOUT");
      if(run.rounds>=10) return update(run,{next:"compose",degraded:true});
      report("decide");
      let a, raw;
      try {raw=await provider.model("decide",context(run),signal);a=action(raw);}
      catch {return fail(run,signal.aborted?"SEARCH_AGENT_TIMEOUT":"SEARCH_AGENT_MODEL_FAILED");}
      run={...run,rounds:run.rounds+1,intent:interpret(raw?.intent,run)};
      if(!a) return fail(run,"SEARCH_AGENT_MODEL_FAILED");
      if(a.kind==="bridge") {
        const branches = !allowBridge || run.observations.some(o=>o.action?.bridge)
          ? [] : bridgeSearches(a.branches,run.observations);
        if (!branches.length) return update(run,{next:"decide",feedback:"此次桥接不可用，请用现有证据选择其他行动。"});
        return update(run,{next:"internal",action:{kind:"bridge",branches},feedback:null});
      }
      if(a.kind==="clarify" && run.rounds<10) {
        const searches=run.observations.filter(o=>o.action?.kind==="search").length;
        const afterWeb=run.observations.at(-1)?.sources?.length;
        if(searches<2 || afterWeb) return update(run,{next:"decide",feedback:afterWeb
          ? "暂不能追问：先用外部候选曲名回查内部索引。"
          : "暂不能追问：先从现有描述提取最明确的短线索，至少执行一次新的内部查询。"});
      }
      if(a.kind==="clarify") return update(run,{action:a,next:run.clarifications<2&&run.rounds<10?"clarify":"compose"});
      if(a.kind==="compose") return update(run,{next:"compose"});
      const key=JSON.stringify(a.kind==="search"?{...a,terms:a.terms.map(t=>t.toLowerCase()).sort()}:a);
      if(run.attempted.includes(key)) {
        if(run.observations.at(-1)?.code==="DUPLICATE") return update(run,{next:"compose",degraded:true});
        return observe({...run,next:"decide"},{status:"error",code:"DUPLICATE",action:a});
      }
      return update(run,{feedback:null,action:a,attempted:[...run.attempted,key],next:a.kind==="web"?"external":"internal"});
    })
    .addNode("internal",({run})=>{
      report("internal");
      const a=run.action;
      if (a.kind==="bridge") {
        for (const branch of a.branches) {
          const found = retrieve(rows,branch.terms,branch);
          run = observe(run,{action:branch,status:found.total?"ok":"empty",total:found.total,
            truncated:found.total>found.rows.length,files:found.rows}).run;
        }
        return update(run,{next:"decide"});
      }
      const found=a.kind==="search"?retrieve(rows,a.terms,a):{
        rows:a.ids.map(id=>byId.get(id)).filter(Boolean),total:a.ids.filter(id=>byId.has(id)).length};
      return observe({...run,next:"decide"},{action:a,status:found.total?"ok":"empty",total:found.total,
        truncated:found.rows.length<found.total,files:found.rows});
    })
    .addNode("external",async ({run})=>{
      report("external");
      const a=run.action;
      if(!allowWeb || !provider.web || run.webCalls>=3 || !externalQueryAllowed(a.query,rows,run.turns))
        return observe({...run,next:"decide"},{status:"error",code:"WEB_NOT_PERMITTED",action:{kind:"web"}});
      run={...run,webCalls:run.webCalls+1,next:"decide"};
      try {
        const sources=list(await provider.web(a.query,signal),5).flatMap((s,i)=>{
          const url=usableUrl(s?.url);
          return url?[{id:`web-${run.webCalls}-${i}`,url,title:clean(s.title,140),snippet:clean(s.snippet,500)}]:[];
        });
        return observe(run,{action:a,status:sources.length?"ok":"empty",sources});
      } catch {return observe(run,{action:a,status:"error",code:"WEB_UNAVAILABLE"});}
    })
    .addNode("clarify",({run})=>{
      report("clarify");
      const {turns,observations,attempted,rounds,webCalls,clarifications,degraded}=run;
      return update(run,{result:{status:"needs_input",question:run.action.question,items:[],missing:[],
        checkpoint:{turns,observations,attempted,rounds,webCalls,clarifications:clarifications+1,degraded}}});
    })
    .addNode("compose",async ({run})=>{
      if(signal.aborted) return fail(run,"SEARCH_AGENT_TIMEOUT");
      report("compose");
      try {
        const draft=await provider.model("compose",context(run),signal);
        if(!Array.isArray(draft?.items)||!Array.isArray(draft?.missing)) return fail(run,"SEARCH_AGENT_MODEL_FAILED");
        return update(run,{draft});
      } catch {return fail(run,signal.aborted?"SEARCH_AGENT_TIMEOUT":"SEARCH_AGENT_MODEL_FAILED");}
    })
    .addNode("verify",async ({run})=>{
      if(run.result) return {run};
      report("verify");
      const observed=new Map(run.observations.flatMap(o=>o.files??[]).map(row=>[row.id,row]));
      const sources=new Map(run.observations.flatMap(o=>o.sources??[]).map(s=>[s.id,s]));
      const seen=new Set(), items=[], missing=unique(list(run.draft.missing,8).map(x=>clean(x,240)).filter(Boolean));
      let rejected=false;
      const checked=await Promise.all(list(run.draft.items,12).map(async item=>{
        const row=observed.get(item?.id),quote=clean(item?.quote,200);
        // Only enforce an explicitly required, unambiguous format in this turn.
        const required=[...query.matchAll(/(?:必须|只要|仅限)[^。！？,，;；]{0,16}?\b(midi|mid|mp3|pdf|xlsx|docx)\b/gi)]
          .map(m=>m[1].toLowerCase().replace(/^midi$/,"mid"));
        if(row && required.length===1 && row.format!==required[0]) return null;
        if(!row||quote.length<3||!fields(row).some(field=>field.includes(quote))) return null;
        let live;
        try {live=await verifyResource(row.id);}catch {return null;}
        if(!live||fingerprint(row)!==fingerprint(projectResource(live))) return null;
        const refs=unique(list(item.sourceIds,4)).map(id=>sources.get(id));
        if(refs.some(ref=>!ref)) return null;
        return {id:row.id,filename:row.filename,quote,reason:clean(item.reason,260),
          tentative:item.tentative!==false,sources:refs.map(({url,title})=>({url,title}))};
      }));
      for(const item of checked) {
        if(!item){rejected=true;continue;}
        if(seen.has(item.id)) continue;
        seen.add(item.id); items.push(item);
      }
      if(rejected) missing.push("部分候选已变化或缺少可核验的依据。");
      if(run.degraded) missing.push("部分检索步骤未完成。");
      const searched=run.observations.some(o=>["search","inspect"].includes(o.action?.kind)&&["ok","empty"].includes(o.status));
      if(!searched && !run.degraded) missing.push("本次没有完成内部索引检索。");
      const status=rejected||run.degraded||!searched ? "partial"
        : items.length ? (missing.length||items.some(i=>i.tentative)?"partial":"completed") : "no_matches";
      return update(run,{result:{status,items,missing}});
    })
    .addEdge(START,"seed")
    .addConditionalEdges("seed",({run})=>run.next,["decide","verify"])
    .addConditionalEdges("decide",({run})=>run.result?END:run.next,
      [END,"decide","internal","external","clarify","compose"])
    .addEdge("internal","decide").addEdge("external","decide")
    .addEdge("clarify",END).addEdge("compose","verify").addEdge("verify",END)
    .compile();
  const {run}=await graph.invoke({run:state},{recursionLimit:40});
  return run.result;
}
