import { requireOfficer } from "../../../../lib/session";
import { safeError } from "../../../../lib/http";
import { batchLimits } from "../../../../lib/batch-upload.mjs";
export async function GET(request:Request) {
  try {await requireOfficer(request.headers);return Response.json(batchLimits(process.env),{headers:{"Cache-Control":"private, no-store"}});}
  catch(error){return safeError(error);}
}
