import { AccessError } from "./policy.mjs";
const fail=code=>{throw new AccessError(code,503);};
export function scoreSourceUrl(value) {
  if(typeof value!=="string"||value.length>2048)return null;
  try {const url=new URL(value);return ["http:","https:"].includes(url.protocol)&&!url.username&&!url.password?url.href:null;}catch{return null;}
}
export function createScoreWebSearch({env=process.env,fetchImpl=fetch}={}) {
  return {async search({query,signal}) {
    if(typeof query!=="string"||!query.trim()||query.length>1000)fail("DOCUMENT_TOOL_INPUT_INVALID");
    const requestSignal=AbortSignal.any([signal,AbortSignal.timeout(45000)].filter(Boolean));
    let response;
    try {response=await fetchImpl("https://api.tavily.com/search",{method:"POST",redirect:"error",signal:requestSignal,
      headers:{"Content-Type":"application/json",...(env.TAVILY_API_KEY?{Authorization:`Bearer ${env.TAVILY_API_KEY}`}:{"X-Tavily-Access-Mode":"keyless"})},
      body:JSON.stringify({query,topic:"general",search_depth:"advanced",max_results:5,include_answer:false,include_raw_content:"text"})});
    }catch{fail("SCORE_SEARCH_TIMEOUT");}
    if(!response.ok){await response.body?.cancel();fail(response.status===401||response.status===403?"SCORE_SEARCH_AUTH":response.status===429||response.status===432?"SCORE_SEARCH_RATE_LIMIT":"SCORE_SEARCH_UNAVAILABLE");}
    const reader=response.body?.getReader();if(!reader)fail("SCORE_SEARCH_UNAVAILABLE");
    let bytes=0;const parts=[];
    try {while(true){const item=await reader.read();if(item.done)break;bytes+=item.value.length;if(bytes>2*1024*1024){void reader.cancel().catch(()=>{});fail("SCORE_SEARCH_TOO_LARGE");}parts.push(item.value);}}
    catch(error){if(error instanceof AccessError)throw error;fail("SCORE_SEARCH_TIMEOUT");}finally{reader.releaseLock();}
    let data;try{data=JSON.parse(Buffer.concat(parts).toString("utf8"));}catch{fail("SCORE_SEARCH_UNAVAILABLE");}
    if(!Array.isArray(data.results))fail("SCORE_SEARCH_UNAVAILABLE");
    // Original webpage bodies remain task-local, bounded and untrusted.
    let remaining=48000;
    return data.results.slice(0,5).flatMap(item=>{
      const url=scoreSourceUrl(item.url);if(!url||remaining<=0)return [];
      const raw=typeof item.raw_content==="string"?item.raw_content:"",snippet=typeof item.content==="string"?item.content:"";
      const content=(raw||snippet).slice(0,Math.min(14000,remaining));remaining-=content.length;
      return [{url,title:typeof item.title==="string"?item.title.slice(0,300):new URL(url).hostname,content,truncated:(raw||snippet).length>content.length}];
    });
  }};
}

// This check is independent of the model: every nonempty lyric line must
// appear in a cited page body. It permits spacing/punctuation normalization,
// but never accepts a model's remembered continuation as source evidence.
const normalize=value=>value.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]/gu,"");
export function supportedSourceFact(value,pages) {
  if(typeof value!=="string"||!value.trim())return false;
  const key=normalize(value);
  return !!key&&pages.some(page=>normalize(page.title+"\n"+page.content).includes(key));
}
export function supportedLyricBlocks(blocks,pages) {
  const byUrl=new Map(pages.map(p=>[p.url,normalize(p.content)]));
  let rejected=0;
  const accepted=[];
  for(const block of Array.isArray(blocks)?blocks:[]) {
    if(typeof block?.text!=="string"||!Array.isArray(block.source_urls)){rejected++;continue;}
    const urls=[...new Set(block.source_urls.map(scoreSourceUrl).filter(url=>url&&byUrl.has(url)))];
    let lines=[];
    const flush=()=>{if(lines.some(line=>line.trim()))accepted.push({text:lines.join("\n").trim(),source_urls:urls});lines=[];};
    for(const line of block.text.split(/\r?\n/)) {
      if(!line.trim()){lines.push(line);continue;}
      const normalized=normalize(line),valid=normalized&&urls.some(url=>byUrl.get(url).includes(normalized));
      if(valid)lines.push(line);else {flush();rejected++;}
    }
    flush();
  }
  return {blocks:accepted.slice(0,32),rejected:rejected+Math.max(0,accepted.length-32)};
}
