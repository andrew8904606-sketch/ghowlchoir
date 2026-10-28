import { randomUUID } from "node:crypto";
import { requireOfficer } from "../../../../lib/session";
import { sameOrigin, safeError, rateLimit } from "../../../../lib/http";
import { AccessError } from "../../../../lib/policy.mjs";
import { createDav } from "../../../../lib/webdav.mjs";
import { repository } from "../../../../lib/repository.mjs";
import { resourcesFor, publicMetadata } from "../../../../lib/resources";
import { validFilename } from "../../../../lib/library-search.mjs";
export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request) {
  const operationId = randomUUID();
  let key: string | undefined, written = false, committed = false, reserved: string | undefined, targetId: string | undefined, previousKey: string | undefined;
  let repo: ReturnType<typeof repository> | undefined;
  let actor: Awaited<ReturnType<typeof requireOfficer>> | undefined;
  try {
    sameOrigin(request);
    actor = await requireOfficer(request.headers);
    if (actor.mode === "review") throw new AccessError("REVIEW_UPLOAD_UNAVAILABLE", 403);
    rateLimit(`upload:${actor.id}`, 20);
    const url = new URL(request.url);
    const filename = url.searchParams.get("filename") || "";
    const bytes = Number(url.searchParams.get("bytes"));
    if (!validFilename(filename) || !Number.isSafeInteger(bytes) || bytes <= 0 || !request.body)
      throw new AccessError("INVALID_INPUT", 400);
    const ext = filename.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
    if (!ext || !["pdf","png","jpg","jpeg","webp","gif","mscz","mscx","mp3","m4a","mid","midi","wav","doc","docx","xls","xlsx","ppt","pptx","txt","md","csv","zip"].includes(ext))
      throw new AccessError("FILE_TYPE_NOT_ALLOWED", 415);
    if (!filename.slice(0, -(ext.length + 1)).trim()) throw new AccessError("INVALID_INPUT", 400);
    const existing = (await resourcesFor(actor)).find(r => r.filename === filename);
    if (existing && (url.searchParams.get("overwrite") !== existing.id || url.searchParams.get("revision") !== existing.updated))
      return Response.json({ code: "FILENAME_EXISTS", existing: publicMetadata(existing) }, { status: 409 });
    if (!existing && url.searchParams.has("overwrite")) throw new AccessError("FILE_CHANGED", 409);
    const id = existing?.id || randomUUID();
    targetId = id;
    previousKey = existing?.storageKey;
    const metadata = {
      filename, title: filename, summary: "", year: "", version: "", category: existing?.category || "archive",
      department: existing?.department || "all", previewMode: "none", previewCurrent: false,
      bytes, updated: new Date().toISOString(), keywords: [], automaticKeywords: [], mime: "application/octet-stream",
      source: "website-upload", transferBlocked: false, sha256: null,
    };
    repo = repository();
    key = `archives/${operationId}.${ext}`;
    await repo.operation(operationId, { phase: "uploading", filename, storageKey: key, targetId: id });
    if (!existing) { await repo.reserve({ id, ...metadata, storageKey: key }); reserved = id; }
    let received = 0;
    const counter = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength;
        if (received > bytes) throw new AccessError("INVALID_INPUT", 400);
        controller.enqueue(chunk);
      },
      flush() { if (received !== bytes) throw new AccessError("INCOMPLETE_UPLOAD", 400); },
    });
    await createDav(process.env).uploadStream(actor, key, request.body.pipeThrough(counter), { bytes, signal: request.signal });
    written = true;
    const current = await requireOfficer(request.headers);
    if (current.id !== actor.id) throw new AccessError("ACCESS_DENIED", 403);
    if (existing) await repo.replace(id, existing.storageKey, { ...metadata, storageKey: key });
    else await repo.publish(id, actor.id);
    committed = true;
    let cleanupPending = false;
    if (existing?.storageKey) {
      try { await createDav(process.env).remove(actor, existing.storageKey); }
      catch { cleanupPending = true; }
    }
    await repo.operation(operationId, { phase: cleanupPending ? "old-file-cleanup-pending" : "complete", filename, targetId: id, ...(cleanupPending ? { storageKey: existing?.storageKey } : {}) }).catch(() => {});
    return Response.json({ id, cleanupPending }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (repo && !committed) {
      let phase = written ? "cleanup-pending" : "result-unconfirmed";
      let safeToClean = false;
      if (written && key && targetId) {
        try {
          const latest = await repo.get(targetId);
          if (latest?.status === "published" && latest.storageKey === key) {
            await repo.operation(operationId, { phase: "commit-confirmed-cleanup-review", storageKey: key, targetId }).catch(() => {});
            return Response.json({ id: targetId, cleanupPending: !!previousKey }, { status: 201 });
          }
          safeToClean = true;
        } catch { phase = "result-unconfirmed"; }
      }
      if (safeToClean && key && actor) {
        try { await createDav(process.env).remove(actor, key); phase = "failed-cleaned"; }
        catch { /* Preserve the operation for reconciliation. */ }
      }
      if (reserved) await repo.fail(reserved).catch(() => {});
      await repo.operation(operationId, { phase, storageKey: key, targetId: reserved }).catch(() => {});
    }
    return safeError(error);
  }
}
