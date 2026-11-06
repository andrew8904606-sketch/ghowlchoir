import { randomUUID } from "node:crypto";
import { AccessError, officerAllowed, resourceAllowed } from "./policy.mjs";
import { validFilename } from "./library-search.mjs";
import { initialGeneration } from "./document-generation-state.mjs";
import { confirmedScoreSearch } from "./score-search-input.mjs";
import { ORIGINAL_FORMATS } from "./upload-formats.mjs";
import { validateArchiveOrigin } from "./archive-origin.mjs";

const types = new Set(ORIGINAL_FORMATS);
export function createDirectUploads({ store, repo, cos, reauthorize, removePrevious, generationConfigured = false }) {
  function allowed(actor) {
    if (actor?.mode !== "live" || !officerAllowed(actor)) throw new AccessError("OFFICER_REQUIRED", 403);
  }
  async function mark(id, operation, changes) { await store.put("operations/" + id, { ...operation, ...changes, updated: new Date().toISOString() }); }
  async function finish(actor, id, operation) {
    let cleanupPending = false;
    if (operation.publishedKey) {
      try { await cos.remove(actor, operation); }
      catch { cleanupPending = true; }
    }
    if (operation.previous?.storageKey) {
      if (operation.previous.uploadGrantExpiresAt > Date.now()) cleanupPending = true;
      else try { await removePrevious(actor, operation.previous); } catch { cleanupPending = true; }
    }
    await mark(id, operation, { phase: cleanupPending ? "old-file-cleanup-pending" : "complete" }).catch(() => {});
    const resource = await repo.get(operation.resourceId);
    return { id: operation.resourceId, cleanupPending, documentVersion: resource?.documentVersion, generation: resource?.generation?.state === "waiting_file" ? initialGeneration(operation.filename,operation.bytes,generationConfigured,resource?.category) : resource?.generation };
  }
  return {
    async start(actor, input) {
      allowed(actor);
      const { filename, bytes, overwrite, revision, sha256, category } = input || {};
      if(category!==undefined&&!["archive","score"].includes(category))throw new AccessError("INVALID_INPUT",400);
      const scoreSearch=confirmedScoreSearch(input?.scoreSearch,category||"archive");
      const archiveOrigin=validateArchiveOrigin(input?.archiveOrigin);
      if (sha256 !== undefined && (typeof sha256 !== "string" || !/^[a-f0-9]{64}$/.test(sha256))) throw new AccessError("INVALID_INPUT", 400);
      if (!validFilename(filename) || !Number.isSafeInteger(bytes) || bytes <= 0) throw new AccessError("INVALID_INPUT", 400);
      if (bytes > 5 * 1024 ** 3) throw new AccessError("COS_FILE_TOO_LARGE", 413);
      const ext = filename.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
      if (!types.has(ext)) throw new AccessError("FILE_TYPE_NOT_ALLOWED", 415);
      if (!filename.slice(0, -(ext.length + 1)).trim()) throw new AccessError("INVALID_INPUT", 400);
      const existing = (await repo.list()).find(r => resourceAllowed(actor, r, "metadata") && r.filename === filename);
      if (existing && (overwrite !== existing.id || revision !== existing.updated)) {
        const { storageKey, storageBucket, storageRegion, uploadGrantExpiresAt, ...safe } = existing;
        return { conflict: safe };
      }
      if (!existing && overwrite) throw new AccessError("FILE_CHANGED", 409);
      const id = randomUUID(), resourceId = existing?.id || randomUUID(), expiresAt = Date.now() + cos.uploadTtl() * 1000;
      const settings = cos.settings();
      const operation = { type: "cos-upload", actorId: actor.id, resourceId, filename, bytes, expiresAt, sha256:sha256||null,category:category||existing?.category||"archive",scoreSearch,archiveOrigin,
        storageProvider: "cos", storageBucket: settings.Bucket, storageRegion: settings.Region,
        storageKey: `archives/incoming/${id}.${ext}`, publishedKey: `archives/${id}.${ext}`,
        previous: existing || null, phase: "authorizing", created: new Date().toISOString(),
      };
      await mark(id, operation, {});
      try {
        const upload = await cos.authorizeUpload(actor, operation.storageKey, bytes, expiresAt);
        const fresh = await reauthorize(); allowed(fresh);
        if (fresh.id !== actor.id) throw new AccessError("ACCESS_DENIED", 403);
        return { uploadId: id, ...upload };
      } catch (error) { await mark(id, operation, { phase: "authorization-failed" }).catch(() => {}); throw error; }
    },
    async complete(actor, id) {
      allowed(actor);
      if (!/^[a-f0-9-]{36}$/.test(id || "")) throw new AccessError("NOT_FOUND", 404);
      const operation = await store.get("operations/" + id);
      if (!operation || operation.type !== "cos-upload" || operation.actorId !== actor.id) throw new AccessError("NOT_FOUND", 404);
      if (await store.get("withdrawals/" + operation.resourceId)) throw new AccessError("FILE_CHANGED", 409);
      cos.assertLocation(operation);
      const publishedKey = operation.publishedKey || operation.storageKey;
      let current = await repo.get(operation.resourceId);
      if (current?.status === "published" && current.storageKey === publishedKey) {
        if (!resourceAllowed(actor, current, "metadata")) throw new AccessError("ACCESS_DENIED", 403);
        return finish(actor, id, operation);
      }
      if (["complete", "old-file-cleanup-pending", "authorization-failed"].includes(operation.phase)) throw new AccessError("FILE_CHANGED", 409);
      if (Date.now() > operation.expiresAt + 86400000) throw new AccessError("UPLOAD_EXPIRED", 409);
      let original;
      try { original = await cos.head(actor, operation); }
      catch (error) { if (error.code === "SOURCE_NOT_FOUND") throw new AccessError("UPLOAD_NOT_RECEIVED", 409); throw error; }
      if (original.bytes !== operation.bytes) throw new AccessError("COS_OBJECT_SIZE_MISMATCH", 409);
      const fresh = await reauthorize(); allowed(fresh);
      if (fresh.id !== actor.id) throw new AccessError("ACCESS_DENIED", 403);
      if (operation.previous) {
        const latest = await repo.get(operation.resourceId);
        if (!latest || !resourceAllowed(fresh, latest, "metadata") || latest.storageKey !== operation.previous.storageKey || latest.updated !== operation.previous.updated)
          throw new AccessError("FILE_CHANGED", 409);
      } else {
        current = await repo.get(operation.resourceId);
        if (current && current.status !== "draft") throw new AccessError("FILE_CHANGED", 409);
        const matching = (await repo.list()).some(r => r.id !== operation.resourceId && r.filename === operation.filename && resourceAllowed(fresh, r, "metadata"));
        if (matching || (current && current.storageKey !== publishedKey)) throw new AccessError("FILE_CHANGED", 409);
      }
      if (operation.publishedKey) {
        const copied = await cos.promote(fresh, operation, { ...operation, storageKey: publishedKey }, original.etag);
        if (copied.bytes !== operation.bytes) throw new AccessError("COS_OBJECT_SIZE_MISMATCH", 409);
      }
      const metadata = { filename: operation.filename, title: operation.filename, summary: "", year: "", version: "",
        scoreSearch:operation.scoreSearch||null,
        archiveOrigin:operation.archiveOrigin||null,
        category: operation.category || operation.previous?.category || "archive", department: operation.previous?.department || "all",
        previewMode: "none", previewCurrent: false, bytes: original.bytes, updated: new Date().toISOString(),
        keywords: [], automaticKeywords: [], mime: "application/octet-stream", source: "website-upload", transferBlocked: false, sha256: operation.sha256||null,
        documentVersion:id,
        storageProvider: "cos", storageKey: publishedKey, storageBucket: operation.storageBucket, storageRegion: operation.storageRegion,
        sourceEtag: original.etag, uploadGrantExpiresAt: operation.publishedKey ? 0 : operation.expiresAt,
      };
      try {
        if (operation.previous) {
          await repo.audit(actor.id, operation.resourceId, "upload", "allowed");
          await repo.replace(operation.resourceId, operation.previous.storageKey, metadata);
        } else {
          if (!current) await repo.reserve({ id: operation.resourceId, ...metadata });
          await repo.publish(operation.resourceId, actor.id);
        }
        const published = await repo.get(operation.resourceId);
        if (published?.status !== "published" || published.storageKey !== publishedKey) throw new AccessError("FILE_CHANGED", 409);
      } catch (error) {
        // Never delete an object after an ambiguous index write. PUT grants may still be valid.
        let latest;
        try { latest = await repo.get(operation.resourceId); } catch {}
        if (latest?.status === "published" && latest.storageKey === publishedKey) return finish(actor, id, operation);
        // A concurrent confirmed deletion must also remove our unpublished copy.
        if (operation.publishedKey && (await store.get("withdrawals/" + operation.resourceId).catch(() => null))?.deleted) {
          await cos.remove(fresh, { ...operation, storageKey: publishedKey }).catch(() => {});
        }
        await mark(id, operation, { phase: "result-unconfirmed" }).catch(() => {});
        throw error;
      }
      return finish(actor, id, operation);
    },
  };
}
