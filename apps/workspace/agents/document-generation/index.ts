import { requireOfficer } from "../../lib/session";
import { sameOrigin, smallJson, safeError, rateLimit } from "../../lib/http";
import { AccessError } from "../../lib/policy.mjs";
import { store } from "../../lib/store.mjs";
import { repository } from "../../lib/repository.mjs";
import { createDocumentModel, documentModelSettings } from "../../lib/document-model.mjs";
import { createDocumentGeneration } from "../../lib/document-generation.mjs";
import { DOCUMENT_CHUNK_BYTES } from "../../lib/document-ingress.mjs";
let service: ReturnType<typeof createDocumentGeneration> | undefined;
function generation() {
  return service ??= createDocumentGeneration({store:store(),repo:repository(),model:createDocumentModel(),configured:!!documentModelSettings().key});
}
export async function onRequest({request}: {request:Request}) {
  try {
    sameOrigin(request);
    const actor=await requireOfficer(request.headers);
    if(actor.mode!=="live")throw new AccessError("OFFICER_REQUIRED",403);
    if(request.method!=="POST")throw new AccessError("INVALID_INPUT",400);
    const url=new URL(request.url),action=url.searchParams.get("action"),version=url.searchParams.get("version")||"";
    // The immutable upload UUID is also the Makers affinity key for all retries.
    if(!/^[a-f0-9-]{36}$/.test(version) || request.headers.get("Makers-Conversation-Id")!==version)throw new AccessError("INVALID_INPUT",400);
    const headers={"Cache-Control":"private, no-store"};
    const reauthorize=()=>requireOfficer(request.headers);
    if(action==="start") {
      rateLimit(`generation:${actor.id}`,20);await smallJson(request);
      return Response.json(await generation().start(actor,{version,conversation:version},reauthorize),{headers});
    }
    const id=url.searchParams.get("id")||"";
    if(!/^[a-f0-9-]{36}$/.test(id))throw new AccessError("INVALID_INPUT",400);
    if(action==="chunk") {
      const index=url.searchParams.get("index")||"";
      if(!/^(0|[1-9][0-9]*)$/.test(index)||request.headers.get("content-type")!=="application/octet-stream"||!request.body)throw new AccessError("INVALID_INPUT",400);
      const reader=request.body.getReader(),parts:Uint8Array[]=[];let bytes=0;
      try {while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.length;
        if(bytes>DOCUMENT_CHUNK_BYTES){await reader.cancel();throw new AccessError("INVALID_INPUT",413);}parts.push(part.value);}}
      finally{reader.releaseLock();}
      const data=new Uint8Array(Buffer.concat(parts));
      try{return Response.json(await generation().receive(actor,{version,id,index:Number(index),data}),{headers});}
      finally{data.fill(0);for(const part of parts)part.fill(0);}
    }
    if(action==="finish")return Response.json(await generation().finish(actor,{version,id},reauthorize),{headers});
    throw new AccessError("INVALID_INPUT",400);
  }catch(error){return safeError(error);}
}
