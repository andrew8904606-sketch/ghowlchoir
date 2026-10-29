import { requireOfficer } from "../../lib/session";
import { sameOrigin, smallJson, safeError } from "../../lib/http";
import { AccessError } from "../../lib/policy.mjs";
import { createDocumentIngress, DOCUMENT_CHUNK_BYTES } from "../../lib/document-ingress.mjs";
import { setTimeout as delay } from "node:timers/promises";

const ingress = createDocumentIngress({afterParse:async()=>{
  // A visible window for the cloud disconnect test, without a paid model call.
  await delay(15000);
}});

// Temporary deployment gate. It has no COS access and never writes the index.
export async function onRequest(context: { request: Request }) {
  const request=context.request;
  try {
    if (process.env.CHOIR_AGENT_CHANNEL_PROBE !== "1") throw new AccessError("NOT_FOUND",404);
    sameOrigin(request);
    const actor=await requireOfficer(request.headers);
    if(actor.mode !== "live" || !actor.admin) throw new AccessError("ACCESS_DENIED",403);
    const url=new URL(request.url), action=url.searchParams.get("action"), id=url.searchParams.get("id")||"";
    if(action === "start" && request.method === "POST") {
      return Response.json(ingress.start(actor.id,await smallJson(request)),{headers:{"Cache-Control":"private, no-store"}});
    }
    if(!/^[a-f0-9-]{36}$/.test(id)) throw new AccessError("INVALID_INPUT",400);
    if(action === "chunk" && request.method === "POST") {
      const rawIndex=url.searchParams.get("index")||"";
      if(!/^(0|[1-9][0-9]*)$/.test(rawIndex)||request.headers.get("content-type")!=="application/octet-stream"||!request.body) throw new AccessError("INVALID_INPUT",400);
      const reader=request.body.getReader(),parts:Uint8Array[]=[];let bytes=0;
      try {while(true){const chunk=await reader.read();if(chunk.done)break;bytes+=chunk.value.length;if(bytes>DOCUMENT_CHUNK_BYTES){await reader.cancel();throw new AccessError("INVALID_INPUT",413);}parts.push(chunk.value);}}
      finally{reader.releaseLock();}
      const data=new Uint8Array(Buffer.concat(parts));
      try{return Response.json(ingress.receive(actor.id,id,Number(rawIndex),data),{headers:{"Cache-Control":"private, no-store"}});}
      finally{data.fill(0);for(const part of parts)part.fill(0);}
    }
    if(action === "finish" && request.method === "POST") {
      return Response.json(await ingress.finish(actor.id,id),{headers:{"Cache-Control":"private, no-store"}});
    }
    if(action === "status" && request.method === "POST") return Response.json(ingress.status(actor.id,id),{headers:{"Cache-Control":"private, no-store"}});
    if(action === "delete" && request.method === "POST") {ingress.remove(actor.id,id);return new Response(null,{status:204});}
    throw new AccessError("INVALID_INPUT",400);
  }catch(error){return safeError(error);}
}
