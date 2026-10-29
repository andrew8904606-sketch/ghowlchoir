import { makersAgentContext, makersResources, requireMakersOfficer, readMakersChunk } from "../../lib/makers-agent.mjs";
import { sameOrigin, smallJson, safeError } from "../../lib/http";
import { AccessError } from "../../lib/policy.mjs";
import { createDocumentIngress } from "../../lib/document-ingress.mjs";
import { setTimeout as delay } from "node:timers/promises";

const ingresses=new WeakMap<object,ReturnType<typeof createDocumentIngress>>();
function channel(env:NodeJS.ProcessEnv) {
  const resources=makersResources(env);
  if(!ingresses.has(resources))ingresses.set(resources,createDocumentIngress({afterParse:async()=>{
  // A visible window for the cloud disconnect test, without a paid model call.
  await delay(15000);
}}));
  return ingresses.get(resources)!;
}

// Temporary deployment gate. It has no COS access and never writes the index.
export async function onRequest(context:unknown) {
  try {
    const {request,env}=makersAgentContext(context);
    if (env.CHOIR_AGENT_CHANNEL_PROBE !== "1") throw new AccessError("NOT_FOUND",404);
    sameOrigin(request,env);
    const actor=await requireMakersOfficer(request,env);
    if(actor.mode !== "live" || !actor.admin) throw new AccessError("ACCESS_DENIED",403);
    const ingress=channel(env);
    const url=new URL(request.url), action=url.searchParams.get("action"), id=url.searchParams.get("id")||"";
    if(action === "start" && request.method === "POST") {
      return Response.json(ingress.start(actor.id,await smallJson(request)),{headers:{"Cache-Control":"private, no-store"}});
    }
    if(!/^[a-f0-9-]{36}$/.test(id)) throw new AccessError("INVALID_INPUT",400);
    if(action === "chunk" && request.method === "POST") {
      const rawIndex=url.searchParams.get("index")||"";
      if(!/^(0|[1-9][0-9]*)$/.test(rawIndex)) throw new AccessError("INVALID_INPUT",400);
      const data=await readMakersChunk(request);
      try{return Response.json(ingress.receive(actor.id,id,Number(rawIndex),data),{headers:{"Cache-Control":"private, no-store"}});}
      finally{data.fill(0);}
    }
    if(action === "finish" && request.method === "POST") {
      return Response.json(await ingress.finish(actor.id,id),{headers:{"Cache-Control":"private, no-store"}});
    }
    if(action === "status" && request.method === "POST") return Response.json(ingress.status(actor.id,id),{headers:{"Cache-Control":"private, no-store"}});
    if(action === "delete" && request.method === "POST") {ingress.remove(actor.id,id);return new Response(null,{status:204});}
    throw new AccessError("INVALID_INPUT",400);
  }catch(error){return safeError(error);}
}
