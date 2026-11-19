import { rateLimit, safeError, sameOrigin, smallJson } from "../../../../lib/http";
import { requireOfficer } from "../../../../lib/session";
import { deleteWechatCode, requireWechatCodeAdmin, saveWechatCode } from "../../../../lib/wechat-codes";

const headers = { "Cache-Control": "private, no-store" };

async function write(request: Request, action: "create" | "update" | "delete") {
  try {
    const actor = await requireOfficer(request.headers);
    requireWechatCodeAdmin(actor);
    sameOrigin(request);
    rateLimit(`wechat-codes:${actor.id}`, 20);
    const input = await smallJson(request);
    if (action === "delete") {
      await deleteWechatCode(input.id);
      return new Response(null, { status: 204, headers });
    }
    const code = await saveWechatCode(input, action === "create");
    return Response.json(code, { headers });
  } catch (error) {
    return safeError(error);
  }
}

export function POST(request: Request) {
  return write(request, "create");
}

export function PATCH(request: Request) {
  return write(request, "update");
}

export function DELETE(request: Request) {
  return write(request, "delete");
}
