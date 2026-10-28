import { randomUUID } from "node:crypto";
import { requireOfficer } from "../../../../../lib/session";
import { getResource, publicMetadata } from "../../../../../lib/resources";
import { repository } from "../../../../../lib/repository.mjs";
import { sameOrigin, safeError, rateLimit } from "../../../../../lib/http";
import { AccessError } from "../../../../../lib/policy.mjs";
import { boundedBytes } from "../../../../../lib/webdav.mjs";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    sameOrigin(request);
    const actor = await requireOfficer(request.headers);
    rateLimit(`keywords:${actor.id}`, 120);
    const { id } = await params;
    const resource = await getResource(actor, id);
    let edit;
    try { edit = JSON.parse((await boundedBytes(request.body, 4096)).toString()); }
    catch { throw new AccessError("INVALID_INPUT", 400); }
    if (!edit || typeof edit !== "object" || Array.isArray(edit)) throw new AccessError("INVALID_INPUT", 400);
    if (edit.value !== null && (typeof edit.value !== "string" || !edit.value.trim() || edit.value.length > 200))
      throw new AccessError("INVALID_KEYWORD", 400);
    if (actor.mode === "review") {
      const words = resource.keywordItems ||= [];
      const existing = edit.id ? words.find(w => w.id === edit.id) : undefined;
      if (edit.id && (!existing || (existing.revision || null) !== (edit.revision || null))) throw new AccessError("KEYWORD_CHANGED", 409);
      if (edit.value && words.some(w => w.id !== edit.id && w.value === edit.value.trim())) throw new AccessError("KEYWORD_EXISTS", 409);
      if (edit.value === null) resource.keywordItems = words.filter(w => w.id !== edit.id);
      else if (existing) { existing.value = edit.value.trim(); existing.revision = randomUUID(); }
      else words.push({ id: randomUUID(), value: edit.value.trim(), revision: randomUUID(), source: "manual" });
      resource.keywords = resource.keywordItems.map(w => w.value);
    } else await repository().editKeyword(id, edit);
    return Response.json({ item: publicMetadata(await getResource(actor, id)) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return safeError(error); }
}
