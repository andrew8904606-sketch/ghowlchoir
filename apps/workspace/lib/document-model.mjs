import { AccessError } from "./policy.mjs";
const fail = code => { throw new AccessError(code, 503); };
function rateWait(ms,signal) {
  return new Promise((resolve,reject)=>{
    signal?.throwIfAborted();
    const abort=()=>{clearTimeout(timer);reject(signal.reason);};
    const timer=setTimeout(()=>{signal?.removeEventListener("abort",abort);resolve();},ms);
    signal?.addEventListener("abort",abort,{once:true});
  });
}
export function documentModelSettings(env = process.env) {
  return { key: env.DASHSCOPE_API_KEY, model: env.CHOIR_DOCUMENT_MODEL || "qwen3.5-flash" };
}
export function createDocumentModel({ env = process.env, fetchImpl = fetch, wait=rateWait } = {}) {
  const { key, model } = documentModelSettings(env);
  async function request(url,options) {
    for(let attempt=0;;attempt++) {
      const response=await fetchImpl(url,options);
      if(response.status!==429||attempt>=2)return response;
      const header=response.headers.get("retry-after"),seconds=header===null?0:Number(header);
      const retryAfter=Number.isFinite(seconds)?Math.max(0,seconds*1000):Math.max(0,Date.parse(header||"")-Date.now())||0;
      // Long provider cooldowns return to the batch queue instead of tying up a task.
      if(retryAfter>60000)return response;
      await response.body?.cancel();
      await wait(Math.max(retryAfter,attempt===0?2000:8000)+Math.floor(Math.random()*500),options.signal);
    }
  }
  return { model, async search({messages, maxTokens, signal}) {
    if (!key) fail("DOCUMENT_MODEL_NOT_CONFIGURED");
    const requestSignal=AbortSignal.any([signal,AbortSignal.timeout(90000)].filter(Boolean));
    let response;
    try {
      response=await request("https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation", {
        method:"POST",redirect:"error",signal:requestSignal,
        headers:{"Content-Type":"application/json",Authorization:`Bearer ${key}`,"X-DashScope-SSE":"enable"},
        body:JSON.stringify({model,input:{messages:messages.map(m=>({role:m.role,content:[{text:m.content}]}))},parameters:{max_tokens:maxTokens,
          temperature:0,enable_thinking:false,incremental_output:true,result_format:"message",enable_search:true,
          search_options:{forced_search:true,search_strategy:"turbo",enable_source:true,enable_citation:false}}}),
      });
    } catch { fail("DOCUMENT_MODEL_TIMEOUT"); }
    if(!response.ok){await response.body?.cancel();fail(response.status===401||response.status===403?"DOCUMENT_MODEL_AUTH":response.status===429?"DOCUMENT_MODEL_RATE_LIMIT":"DOCUMENT_MODEL_UNAVAILABLE");}
    let content="",usage={},searched=false,bytes=0,pending="";
    const sources=new Map();
    function accept(chunk) {
      if(chunk.code)fail("DOCUMENT_MODEL_UNAVAILABLE");
      if(chunk.output?.choices?.[0]?.finish_reason==="length")fail("DOCUMENT_MODEL_INVALID_OUTPUT");
      const part=chunk.output?.choices?.[0]?.message?.content;
      content+=typeof part==="string"?part:Array.isArray(part)?part.map(p=>p.text||"").join(""):"";
      if(chunk.usage)usage=chunk.usage;
      for(const info of [chunk.output?.search_info,chunk.search_info])for(const source of info?.search_results||[]) {
        if(typeof source.url==="string"&&source.url.length<=2048&&/^https?:\/\//.test(source.url)&&sources.size<20)
          sources.set(source.url,{url:source.url,title:typeof source.title==="string"?source.title.slice(0,300):""});
      }
      if(chunk.usage?.plugins?.search?.count>0 || (chunk.output?.search_info?.search_results||chunk.search_info?.search_results)?.length)searched=true;
    }
    const reader=response.body?.getReader();if(!reader)fail("DOCUMENT_MODEL_INVALID_OUTPUT");
    const decoder=new TextDecoder(),sse=(response.headers.get("content-type")||"").includes("text/event-stream");
    function event(value){const data=value.split("\n").filter(l=>l.startsWith("data:")).map(l=>l.slice(5).trimStart()).join("\n");if(data&&data!=="[DONE]")accept(JSON.parse(data));}
    try {
      while(true){const item=await reader.read();if(item.done)break;bytes+=item.value.length;if(bytes>2*1024*1024)fail("DOCUMENT_MODEL_INVALID_OUTPUT");
        pending=(pending+decoder.decode(item.value,{stream:true})).replace(/\r\n/g,"\n");
        if(sse){let end;while((end=pending.indexOf("\n\n"))>=0){event(pending.slice(0,end));pending=pending.slice(end+2);}}
      }
      pending+=decoder.decode();if(pending.trim()){if(sse)event(pending);else accept(JSON.parse(pending));}
    } catch(error) {if(error instanceof AccessError)throw error;fail(requestSignal.aborted?"DOCUMENT_MODEL_TIMEOUT":"DOCUMENT_MODEL_INVALID_OUTPUT");}
    finally {void reader.cancel().catch(()=>{});reader.releaseLock();}
    if(!content||!searched)fail("DOCUMENT_SEARCH_UNCONFIRMED");
    return {message:{content},usage,sources:[...sources.values()]};
  }, async complete({messages, tools, maxTokens, signal}) {
    if (!key) fail("DOCUMENT_MODEL_NOT_CONFIGURED");
    let response;
    try {
      response = await request("https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions", {
        method:"POST", redirect:"error", signal:AbortSignal.any([signal, AbortSignal.timeout(90000)].filter(Boolean)),
        headers:{"Content-Type":"application/json", Authorization:`Bearer ${key}`},
        body:JSON.stringify({model,messages,...(tools?.length?{tools,tool_choice:"auto"}:{tool_choice:"none"}),max_tokens:maxTokens,temperature:0,enable_thinking:false}),
      });
    } catch { fail("DOCUMENT_MODEL_TIMEOUT"); }
    if (!response.ok) { await response.body?.cancel(); fail(response.status === 401 || response.status === 403 ? "DOCUMENT_MODEL_AUTH" : response.status === 429 ? "DOCUMENT_MODEL_RATE_LIMIT" : "DOCUMENT_MODEL_UNAVAILABLE"); }
    const reader = response.body?.getReader(); if (!reader) fail("DOCUMENT_MODEL_INVALID_OUTPUT");
    const parts=[]; let bytes=0;
    try { while(true) { const item=await reader.read();if(item.done)break;bytes+=item.value.length;
      if(bytes>2*1024*1024){await reader.cancel();fail("DOCUMENT_MODEL_INVALID_OUTPUT");}parts.push(item.value); } }
    finally { reader.releaseLock(); }
    let body;try {body=JSON.parse(Buffer.concat(parts).toString("utf8"));}catch {fail("DOCUMENT_MODEL_INVALID_OUTPUT");}
    const message=body.choices?.[0]?.message;
    if(!message || body.choices[0].finish_reason === "length")fail("DOCUMENT_MODEL_INVALID_OUTPUT");
    return {message,usage:body.usage||{}};
  }};
}
