import { rateLimit, safeError, sameOrigin, smallJson } from "../../../../lib/http";
import { requireOfficer } from "../../../../lib/session";
import { requireWechatCodeAdmin, saveWechatCode } from "../../../../lib/wechat-codes";

async function save(request: Request, create: boolean) {
  try {
    const actor = await requireOfficer(request.headers);
    requireWechatCodeAdmin(actor);
    sameOrigin(request);
    rateLimit(`wechat-codes:${actor.id}`, 20);
    const code = await saveWechatCode(await smallJson(request), create);
    return Response.json(code, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return safeError(error);
  }
}

export function POST(request: Request) {
  return save(request, true);
}

export function PATCH(request: Request) {
  return save(request, false);
}
