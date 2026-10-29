import { AccessError } from "./policy.mjs";
const fail = code => { throw new AccessError(code, 503); };
export function documentModelSettings(env = process.env) {
  return { key: env.DASHSCOPE_API_KEY, model: env.CHOIR_DOCUMENT_MODEL || "qwen3.5-flash" };
}
export function createDocumentModel({ env = process.env, fetchImpl = fetch } = {}) {
  const { key, model } = documentModelSettings(env);
  return { model, async complete({messages, tools, maxTokens, signal}) {
    if (!key) fail("DOCUMENT_MODEL_NOT_CONFIGURED");
    let response;
    try {
      response = await fetchImpl("https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions", {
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
