import { requireOfficer } from "../../../../lib/session";
import { sameOrigin, safeError, rateLimit, smallJson } from "../../../../lib/http";
import { createCos } from "../../../../lib/cos.mjs";
import { createDav } from "../../../../lib/webdav.mjs";
import { createDirectUploads } from "../../../../lib/direct-uploads.mjs";
import { repository } from "../../../../lib/repository.mjs";
import { store } from "../../../../lib/store.mjs";
import { AccessError } from "../../../../lib/policy.mjs";
export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const actor = await requireOfficer(request.headers);
    if (actor.mode === "review") throw new AccessError("REVIEW_UPLOAD_UNAVAILABLE", 403);
    const data = await smallJson(request);
    const cos = createCos();
    const uploads = createDirectUploads({ store: store(), repo: repository(), cos,
      generationConfigured:!!process.env.DASHSCOPE_API_KEY,
      reauthorize: () => requireOfficer(request.headers),
      removePrevious: async (current: typeof actor, resource: { storageProvider?: string; storageKey: string }) => {
        if (resource.storageProvider === "cos") await cos.remove(current, resource);
        else await createDav(process.env).remove(current, resource.storageKey);
      },
    });
    if (data.uploadId) {
      rateLimit(`upload-complete:${actor.id}`, 120);
      return Response.json(await uploads.complete(actor, data.uploadId), { status: 201, headers: { "Cache-Control": "private, no-store" } });
    }
    rateLimit(`upload:${actor.id}`, 120);
    const result = await uploads.start(actor, data);
    if (result.conflict) return Response.json({ code: "FILENAME_EXISTS", existing: result.conflict }, { status: 409 });
    return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return safeError(error); }
}
