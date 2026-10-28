import { randomUUID } from "node:crypto";
import { requireOfficer } from "../../../../lib/session";
import { repository } from "../../../../lib/repository.mjs";
import { reviewResources, type Resource } from "../../../../lib/resources";
import { AccessError, safeStorageKey } from "../../../../lib/policy.mjs";
import { sameOrigin, safeError, rateLimit } from "../../../../lib/http";
import { boundedBytes } from "../../../../lib/webdav.mjs";
import { createCos } from "../../../../lib/cos.mjs";
import { createDeletions } from "../../../../lib/deletions.mjs";
export const runtime = "nodejs";
export const maxDuration = 120;
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const actor = await requireOfficer(request.headers);
    if (!actor.admin) throw new AccessError("ACCESS_DENIED", 403);
    rateLimit(`write:${actor.id}`, 10);
    const text = (await boundedBytes(request.body, 16000)).toString();
    const input = JSON.parse(text);
    function field(name: string, max = 200) {
      if (
        typeof input[name] !== "string" ||
        !input[name].trim() ||
        input[name].length > max
      )
        throw new AccessError("INVALID_INPUT", 400);
      return input[name].trim();
    }
    const title = field("title"),
      summary = field("summary", 2000),
      year = field("year", 30),
      version = field("version", 30),
      category = field("category", 20),
      department = field("department", 30);
    if (
      !["archive", "score", "handbook"].includes(category) ||
      !["all", actor.department].includes(department)
    )
      throw new AccessError("INVALID_SCOPE", 403);
    if (category === "score" && input.previewMode !== "none")
      throw new AccessError("SCORE_PREVIEW_FORBIDDEN", 400);
    const previewMode =
      input.previewMode === "pdf" && category !== "score" ? "pdf" : "none";
    const id = randomUUID();
    if (actor.mode === "review") {
      const items = reviewResources(actor);
      if (items.length >= 30) throw new AccessError("REVIEW_LIMIT", 400);
      items.unshift({
        id,
        title,
        summary,
        year,
        version,
        category: category as Resource["category"],
        department,
        status: "published",
        previewMode,
        previewCurrent: previewMode === "pdf",
        filename: `示例-${title}.${category === "score" ? "txt" : "pdf"}`,
        mime: category === "score" ? "text/plain" : "application/pdf",
        bytes: 0,
        updated: "本地示例",
      });
    } else {
      const storageKey = field("storageKey", 500),
        filename = field("filename");
      safeStorageKey(storageKey);
      const previewStorageKey =
        previewMode === "pdf" ? field("previewStorageKey", 500) : null;
      if (previewStorageKey) safeStorageKey(previewStorageKey);
      await repository().reserve({
        id,
        title,
        summary,
        year,
        version,
        category,
        department,
        previewMode,
        filename,
        storageKey,
        previewStorageKey,
        mime: "application/octet-stream",
        bytes: 0,
        updated: new Date().toISOString(),
      });
      await repository().publish(id, actor.id);
    }
    return Response.json({ id }, { status: 201 });
  } catch (e) {
    return safeError(e);
  }
}
export async function DELETE(request: Request) {
  try {
    sameOrigin(request);
    const actor = await requireOfficer(request.headers);
    rateLimit(`write:${actor.id}`, 10);
    const { id, revision } = JSON.parse((await boundedBytes(request.body, 4096)).toString());
    if (typeof id !== "string") throw new AccessError("INVALID_INPUT", 400);
    if (actor.mode === "review") {
      const item = reviewResources(actor).find((r) => r.id === id);
      if (!item) throw new AccessError("NOT_FOUND", 404);
      if (item.updated !== revision) throw new AccessError("FILE_CHANGED", 409);
      const items = reviewResources(actor);
      items.splice(items.indexOf(item), 1);
    } else {
      await createDeletions({ repo: repository(), cos: createCos(), reauthorize: () => requireOfficer(request.headers) }).remove(actor, id, revision);
    }
    return Response.json({ ok: true });
  } catch (e) {
    return safeError(e);
  }
}
