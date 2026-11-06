import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { createStore } from "./store.mjs";
import { createRepository } from "./repository.mjs";
import { createIdentity, sessionToken } from "./identity.mjs";
import { siteForHost } from "./site-routing.mjs";
import { AccessError, officerAllowed } from "./policy.mjs";
import { DOCUMENT_CHUNK_BYTES } from "./document-ingress.mjs";
const runtimes=new Map();
const fail=(code,status=400)=>{throw new AccessError(code,status);};
export function makersAgentContext(context) {
  const raw=context?.request;
  if(!raw || !raw.headers || typeof raw.url!=="string")fail("DOCUMENT_AGENT_REQUEST_INVALID",503);
  // Makers Node handlers can supply parsed objects, while Web/dev adapters use
  // Request. Neither form is allowed to mutate process-wide environment state.
  const env=context.env ? {...context.env,NODE_ENV:context.env.NODE_ENV||"production"} : process.env;
  if(typeof raw.headers.get==="function" && typeof raw.body?.getReader==="function")return {request:raw,env};
  if(typeof raw.headers.get==="function" && typeof raw.arrayBuffer==="function")return {request:raw,env};
  const headers=typeof raw.headers.get==="function"?new Headers(raw.headers):new Headers();
  if(typeof raw.headers.get!=="function")for(const [key,value] of Object.entries(raw.headers))if(value!==undefined)headers.set(key,Array.isArray(value)?value.join(key.toLowerCase()==="cookie"?"; ":", "):String(value));
  let url;
  try {
    // An absolute platform request URL retains the browser-facing authority.
    // A relative Node URL must use its own Host, never the configured site's
    // origin: otherwise a preview request could be mistaken for production.
    const base=headers.get("host")?`${env.NODE_ENV==="production"?"https":"http"}://${headers.get("host")}`:undefined;
    url=new URL(raw.url,base);
  }catch{fail("DOCUMENT_AGENT_REQUEST_INVALID",503);}
  if(!headers.has("host"))headers.set("host",url.host);
  let body=raw.body;
  if(body!==undefined && body!==null && !(body instanceof Uint8Array) && !(body instanceof ArrayBuffer) && typeof body!=="string" && typeof body.getReader!=="function") {
    if(headers.get("content-type")?.toLowerCase().startsWith("application/json")){
      body=JSON.stringify(body);
      if(Buffer.byteLength(body)>4*Math.ceil(DOCUMENT_CHUNK_BYTES/3)+64)fail("INVALID_INPUT",413);
    }
    else if(body.type==="Buffer" && Array.isArray(body.data) && body.data.length<=DOCUMENT_CHUNK_BYTES && body.data.every(n=>Number.isInteger(n)&&n>=0&&n<=255))body=Uint8Array.from(body.data);
    else fail("DOCUMENT_AGENT_BODY_UNSUPPORTED",415);
  }
  if(body==null && typeof raw[Symbol.asyncIterator]==="function")body=Readable.toWeb(raw);
  if(raw.isBase64Encoded && typeof body==="string")body=Buffer.from(body,"base64");
  const method=(raw.method||"GET").toUpperCase();
  const request=new Request(url,{method,headers,...(!["GET","HEAD"].includes(method)&&body!=null?{body,duplex:"half"}:{})});
  return {request,env};
}
export function makersResources(env) {
  const keys=["NODE_ENV","BETTER_AUTH_URL","CHOIR_STORAGE","CHOIR_LOCAL_DATA","BETTER_AUTH_SECRET","MAKERS_PROJECT_ID","MAKERS_API_TOKEN","PAGES_PROJECT_ID","PAGES_BLOB_DEPLOY_CREDENTIAL","MAKERS_STORE_NAME","DASHSCOPE_API_KEY","CHOIR_DOCUMENT_MODEL","TAVILY_API_KEY","COS_BUCKET","COS_REGION","COS_SECRET_ID","COS_SECRET_KEY"];
  const key=createHash("sha256").update(JSON.stringify(keys.map(k=>env[k]||""))).digest("hex");
  if(!runtimes.has(key)) {
    let store;
    try{store=createStore(env);}catch(error){if(["STORE_NOT_CONFIGURED","LOCAL_STORAGE_FORBIDDEN"].includes(error.message))fail("DOCUMENT_AGENT_STORAGE_NOT_CONFIGURED",503);throw error;}
    runtimes.set(key,{store,repo:createRepository(store),identity:createIdentity(store)});
    if(runtimes.size>4)runtimes.delete(runtimes.keys().next().value);
  }
  return runtimes.get(key);
}
export async function requireMakersOfficer(request,env) {
  // Makers may rewrite Host to an internal gateway. The absolute request URL
  // is authoritative for routing; forwarded headers cannot grant access.
  if(siteForHost(new URL(request.url).host,env)!=="workspace"){
    const error=new AccessError("NOT_FOUND",404);error.diagnostic="DOCUMENT_AGENT_HOST_REJECTED";throw error;
  }
  const token=sessionToken(request.headers);if(!token)fail("LOGIN_REQUIRED",401);
  const actor=await makersResources(env).identity.session(token);
  if(!officerAllowed(actor)||actor.mode!=="live")fail("OFFICER_REQUIRED",403);
  return actor;
}
export async function readMakersChunk(request) {
  const json=request.headers.get("content-type")?.toLowerCase().startsWith("application/json");
  if(!json && request.headers.get("content-type")!=="application/octet-stream")fail("INVALID_INPUT");
  if(!request.body)fail("INVALID_INPUT");
  const max=json?4*Math.ceil(DOCUMENT_CHUNK_BYTES/3)+64:DOCUMENT_CHUNK_BYTES;
  const reader=request.body.getReader(),parts=[];let bytes=0;
  try{while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.length;if(bytes>max){await reader.cancel();fail("INVALID_INPUT",413);}parts.push(part.value);}}
  finally{reader.releaseLock();}
  const raw=Buffer.concat(parts);
  try {
    if(!json)return Uint8Array.from(raw);
    let value;try{value=JSON.parse(raw.toString("utf8"));}catch{fail("INVALID_INPUT");}
    if(!value||typeof value.data!=="string"||Object.keys(value).some(key=>key!=="data")||!value.data.length||value.data.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(value.data))fail("INVALID_INPUT");
    const decoded=Buffer.from(value.data,"base64");
    if(decoded.length>DOCUMENT_CHUNK_BYTES||decoded.toString("base64")!==value.data){decoded.fill(0);fail("INVALID_INPUT");}
    return decoded;
  }finally{raw.fill(0);for(const part of parts)part.fill(0);}
}
