import { sameOrigin, smallJson, safeError, rateLimit } from "../../lib/http";
import { AccessError } from "../../lib/policy.mjs";
import { makersAgentContext, makersResources, requireMakersOfficer, readMakersChunk } from "../../lib/makers-agent.mjs";
import { createDocumentModel, documentModelSettings } from "../../lib/document-model.mjs";
import { createDocumentGeneration } from "../../lib/document-generation.mjs";
import { createCos } from "../../lib/cos.mjs";
const services=new WeakMap<object,ReturnType<typeof createDocumentGeneration>>();
function generation(env:NodeJS.ProcessEnv) {
  const resources=makersResources(env);
  if(!services.has(resources))services.set(resources,createDocumentGeneration({store:resources.store,repo:resources.repo,model:createDocumentModel({env}),readStoredSource:(actor:unknown,resource:unknown)=>createCos(env).readDocument(actor,resource),configured:!!documentModelSettings(env).key}));
  return services.get(resources)!;
}
export async function onRequest(context:unknown) {
  try {
    const {request,env}=makersAgentContext(context);
    sameOrigin(request,env);
    const actor=await requireMakersOfficer(request,env);
    if(actor.mode!=="live")throw new AccessError("OFFICER_REQUIRED",403);
    if(request.method!=="POST")throw new AccessError("INVALID_INPUT",400);
    const url=new URL(request.url),action=url.searchParams.get("action"),version=url.searchParams.get("version")||"";
    // The immutable upload UUID is also the Makers affinity key for all retries.
    if(!/^[a-f0-9-]{36}$/.test(version) || request.headers.get("Makers-Conversation-Id")!==version)throw new AccessError("INVALID_INPUT",400);
    const headers={"Cache-Control":"private, no-store"};
    const reauthorize=()=>requireMakersOfficer(request,env);
    if(action==="refresh") {
      rateLimit(`generation:${actor.id}`,120);await smallJson(request);
      return Response.json(await generation(env).refreshStored(actor,{version},reauthorize),{headers});
    }
    if(action==="start") {
      rateLimit(`generation:${actor.id}`,120);const input=await smallJson(request);
      if(input.retryScoreSearch)rateLimit(`score-retry:${actor.id}`,10);
      return Response.json(await generation(env).start(actor,{version,conversation:version,retryScoreSearch:input.retryScoreSearch,scoreSearch:input.scoreSearch,scoreSearchHint:input.scoreSearchHint},reauthorize),{headers});
    }
    const id=url.searchParams.get("id")||"";
    if(!/^[a-f0-9-]{36}$/.test(id))throw new AccessError("INVALID_INPUT",400);
    if(action==="chunk") {
      const index=url.searchParams.get("index")||"";
      if(!/^(0|[1-9][0-9]*)$/.test(index))throw new AccessError("INVALID_INPUT",400);
      const data=await readMakersChunk(request);
      try{return Response.json(await generation(env).receive(actor,{version,id,index:Number(index),data}),{headers});}
      finally{data.fill(0);}
    }
    if(action==="finish")return Response.json(await generation(env).finish(actor,{version,id},reauthorize),{headers});
    throw new AccessError("INVALID_INPUT",400);
  }catch(error){return safeError(error);}
}
