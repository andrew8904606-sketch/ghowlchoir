import { requireOfficer } from "../../../../../lib/session";
import { getResource } from "../../../../../lib/resources";
import { fileBytes } from "../../../../../lib/files";
import {
  parseRange,
  resourceAllowed,
  AccessError,
} from "../../../../../lib/policy.mjs";
import { safeError, rateLimit } from "../../../../../lib/http";
import { repository } from "../../../../../lib/repository.mjs";
async function handle(
  request: Request,
  { params }: { params: Promise<{ id: string; action: string }> },
) {
  try {
    const actor = await requireOfficer(request.headers);
    rateLimit(`file:${actor.id}`, 30);
    const { id, action } = await params;
    if (!["preview", "download"].includes(action))
      throw new AccessError("NOT_FOUND", 404);
    const resource = await getResource(actor, id);
    if (resource.transferBlocked || resource.bytes > 4 * 1024 * 1024)
      throw new AccessError("FILE_TOO_LARGE", 413);
    const bytes = await fileBytes(
      actor,
      resource,
      action as "preview" | "download",
    );
    if (
      action === "preview" &&
      (bytes.length > 4 * 1024 * 1024 ||
        bytes.subarray(0, 5).toString() !== "%PDF-")
    )
      throw new AccessError("INVALID_PDF", 415);
    // Revalidate after an upstream wait: a revoked session must not receive newly fetched bytes.
    const current = await requireOfficer(request.headers);
    const latest = await getResource(current, id);
    if (!resourceAllowed(current, latest, action))
      throw new AccessError("ACCESS_DENIED", 403);
    if (
      latest.version !== resource.version ||
      latest.storageKey !== resource.storageKey ||
      latest.previewStorageKey !== resource.previewStorageKey
    )
      throw new AccessError("FILE_CHANGED", 409);
    const range = parseRange(request.headers.get("range"), bytes.length);
    const filename = encodeURIComponent(
      resource.filename.replace(/[\r\n]/g, ""),
    );
    const headers = new Headers({
      "Content-Type":
        action === "preview" ? "application/pdf" : "application/octet-stream",
      "Content-Disposition": `${action === "preview" ? "inline" : "attachment"}; filename="document"; filename*=UTF-8''${filename}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Accept-Ranges": "bytes",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    });
    let body = bytes;
    let status = 200;
    if (range) {
      body = bytes.subarray(range.start, range.end + 1);
      status = 206;
      headers.set(
        "Content-Range",
        `bytes ${range.start}-${range.end}/${bytes.length}`,
      );
    }
    headers.set("Content-Length", String(body.length));
    if (actor.mode === "live")
      await repository().audit(actor.id, id, action, "allowed");
    return new Response(
      request.method === "HEAD" ? null : new Uint8Array(body),
      { status, headers },
    );
  } catch (e) {
    return safeError(e);
  }
}
export const GET = handle;
export const HEAD = handle;
