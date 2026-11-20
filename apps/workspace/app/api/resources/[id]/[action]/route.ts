import { randomUUID } from "node:crypto";
import { requireOfficer } from "../../../../../lib/session";
import { getResource } from "../../../../../lib/resources";
import { fileBytes } from "../../../../../lib/files";
import { createDav } from "../../../../../lib/webdav.mjs";
import { createCos } from "../../../../../lib/cos.mjs";
import { AccessError } from "../../../../../lib/policy.mjs";
import { safeError, rateLimit } from "../../../../../lib/http";
import { repository } from "../../../../../lib/repository.mjs";
export const runtime = "nodejs";
export const maxDuration = 120;

async function handle(request: Request, { params }: { params: Promise<{ id: string; action: string }> }) {
  const search = new URL(request.url).searchParams;
  const ticket = search.get("delivery"), authorization = search.get("authorize") === "1";
  const native = !authorization && request.method === "GET" && !!ticket && /^[a-f0-9-]{36}$/.test(ticket);
  let original: Response | undefined;
  let objectStore: ReturnType<typeof createCos> | undefined;
  let cosOriginal: { bytes: number; etag: string } | undefined;
  try {
    const actor = await requireOfficer(request.headers);
    rateLimit(`file:${actor.id}`, 120);
    const { id, action } = await params;
    if (action !== "download") throw new AccessError("ACCESS_DENIED", 403);
    const resource = await getResource(actor, id, "header");
    if (authorization && resource.storageProvider !== "cos") {
      // Samples and unmigrated originals keep their existing native path; no extra original read.
      return Response.json({ url: `/api/resources/${encodeURIComponent(id)}/download${ticket && /^[a-f0-9-]{36}$/.test(ticket) ? `?delivery=${ticket}` : ""}` }, { headers: { "Cache-Control": "private, no-store" } });
    }
    if (actor.mode === "review") {
      original = new Response(new Uint8Array(await fileBytes(actor, resource, "download")));
    } else {
      try {
        if (resource.storageProvider === "cos") {
          objectStore = createCos();
          cosOriginal = await objectStore.head(actor, resource);
        } else {
          original = await createDav(process.env).openDownload(actor, resource.storageKey!, { signal: request.signal, head: request.method === "HEAD" });
        }
      } catch (error) {
        if ((error as { code?: string }).code === "SOURCE_NOT_FOUND" && request.method === "GET") {
          // A broken or renamed root is not evidence that every original has vanished.
          if (objectStore) await objectStore.confirmBucket(actor);
          else await createDav(process.env).confirmRoot(actor);
          const current = await requireOfficer(request.headers);
          await getResource(current, id, "header");
          try { await repository().forgetMissing(id, resource.storageKey); }
          catch (cleanupError) {
            if ((cleanupError as { code?: string }).code === "FILE_CHANGED") throw cleanupError;
            throw new AccessError("MISSING_INDEX_CLEANUP_FAILED", 503);
          }
        }
        throw error;
      }
    }
    // Recheck access after the upstream wait, before returning any original bytes.
    const current = await requireOfficer(request.headers);
    const latest = await getResource(current, id, "header");
    if (latest.storageKey !== resource.storageKey || latest.updated !== resource.updated) throw new AccessError("FILE_CHANGED", 409);
    if (objectStore && cosOriginal) {
      if (request.method === "HEAD") return new Response(null, { headers: {
        "Content-Length": String(cosOriginal.bytes), "Content-Type": "application/octet-stream", "Cache-Control": "private, no-store",
      } });
      const location = await objectStore.downloadUrl(current, latest);
      await repository().recordAccess(id).catch(() => {});
      if (authorization) return Response.json({ url: location }, { headers: { "Cache-Control": "private, no-store" } });
      // Only the short redirect passes through Makers; COS serves the original attachment.
      return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
    }
    const filename = encodeURIComponent(resource.filename).replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
    const headers = new Headers({
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="document"; filename*=UTF-8''${filename}`,
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox", "X-Frame-Options": "SAMEORIGIN",
    });
    const length = original!.headers.get("content-length");
    if (length && /^\d+$/.test(length)) headers.set("Content-Length", length);
    if (actor.mode === "live" && request.method === "GET")
      await repository().recordAccess(id).catch(() => {});
    if (request.method === "HEAD") { await original!.body?.cancel(); return new Response(null, { headers }); }
    // Returning the upstream stream applies backpressure without buffering an entire file.
    return new Response(original!.body, { headers });
  } catch (error) {
    await original?.body?.cancel().catch(() => {});
    const response = safeError(error);
    if (!native) return response;
    const data = await response.json();
    const nonce = randomUUID();
    // Only a fixed error code and a random request ID cross the frame boundary.
    const payload = JSON.stringify({ type: "choir-download-error", delivery: ticket, code: data.code, requestId: data.requestId }).replace(/</g, "\\u003c");
    return new Response(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>下载未完成</title><p>下载未完成，请返回资料列表查看提示。</p><script nonce="${nonce}">parent.postMessage(${payload},location.origin)</script></html>`, {
      status: response.status,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store", "X-Frame-Options": "SAMEORIGIN", "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; frame-ancestors 'self'` },
    });
  }
}
export const GET = handle;
export const HEAD = handle;
