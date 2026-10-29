import { requireOfficer } from "../../../../../lib/session";
import { getResource, publicMetadata } from "../../../../../lib/resources";
import { safeError, rateLimit } from "../../../../../lib/http";
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}) {
  try {
    const actor=await requireOfficer(request.headers);rateLimit(`generation-status:${actor.id}`,60);
    return Response.json({item:publicMetadata(await getResource(actor,(await params).id))},{headers:{"Cache-Control":"private, no-store"}});
  }catch(error){return safeError(error);}
}
