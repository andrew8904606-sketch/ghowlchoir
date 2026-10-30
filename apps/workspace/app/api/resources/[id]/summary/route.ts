import { randomUUID } from "node:crypto";
import { requireOfficer } from "../../../../../lib/session";
import { getResource, publicMetadata } from "../../../../../lib/resources";
import { repository } from "../../../../../lib/repository.mjs";
import { sameOrigin, safeError, rateLimit } from "../../../../../lib/http";
import { AccessError } from "../../../../../lib/policy.mjs";
import { boundedBytes } from "../../../../../lib/webdav.mjs";
import { summaryRevision, validateSummary } from "../../../../../lib/resource-summary.mjs";
export async function PATCH(request:Request,{params}:{params:Promise<{id:string}>}) {
  try {
    sameOrigin(request);
    const actor=await requireOfficer(request.headers);rateLimit(`summary:${actor.id}`,60);
    const {id}=await params,resource=await getResource(actor,id);
    let input;try{input=JSON.parse((await boundedBytes(request.body,128*1024)).toString());}catch{throw new AccessError("INVALID_INPUT",400);}
    if(!input||typeof input!=="object"||Array.isArray(input))throw new AccessError("INVALID_INPUT",400);
    const summary=validateSummary(input.summary);
    if(actor.mode==="review") {
      if(input.revision!==summaryRevision(resource))throw new AccessError("SUMMARY_CHANGED",409);
      resource.summary=summary;resource.summaryRevision=randomUUID();
    } else await repository().editSummary(id,{summary,revision:input.revision});
    return Response.json({item:publicMetadata(await getResource(actor,id))},{headers:{"Cache-Control":"private, no-store"}});
  }catch(error){return safeError(error);}
}
