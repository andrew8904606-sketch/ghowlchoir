import { requireOfficer } from "../../../../lib/session";
import { sameOrigin, safeError, rateLimit } from "../../../../lib/http";
import { AccessError } from "../../../../lib/policy.mjs";
import { createDav } from "../../../../lib/webdav.mjs";
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const actor = await requireOfficer(request.headers);
    if (!actor.admin || actor.mode !== "live")
      throw new AccessError("ACCESS_DENIED", 403);
    rateLimit(`probe:${actor.id}`, 3);
    await createDav(process.env).check(actor);
    return Response.json(
      { ok: true },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    return safeError(e);
  }
}
