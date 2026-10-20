import { createHash, randomUUID } from "node:crypto";
import { requireOfficer } from "../../../../lib/session";
import { sameOrigin, safeError, rateLimit } from "../../../../lib/http";
import { AccessError } from "../../../../lib/policy.mjs";
import {
  createDav,
  boundedBytes,
  UPLOAD_LIMIT,
} from "../../../../lib/webdav.mjs";
import { parseUpload } from "../../../../lib/upload-input.mjs";
import { repository } from "../../../../lib/repository.mjs";
export const runtime = "nodejs";
export async function POST(request: Request) {
  let id: string | undefined;
  try {
    sameOrigin(request);
    const actor = await requireOfficer(request.headers);
    if (!actor.admin || actor.mode !== "live")
      throw new AccessError("ACCESS_DENIED", 403);
    rateLimit(`upload:${actor.id}`, 5);
    const type = request.headers.get("content-type") || "";
    if (!type.startsWith("multipart/form-data;"))
      throw new AccessError("INVALID_INPUT", 400);
    if (Number(request.headers.get("content-length")) > UPLOAD_LIMIT + 64000)
      throw new AccessError("FILE_TOO_LARGE", 413);
    const bytes = await boundedBytes(request.body, UPLOAD_LIMIT + 64000);
    let form: FormData;
    try {
      form = await new Response(new Uint8Array(bytes), {
        headers: { "Content-Type": type },
      }).formData();
    } catch {
      throw new AccessError("INVALID_INPUT", 400);
    }
    const {
      filename,
      ext,
      title,
      summary,
      year,
      version,
      category,
      department,
      preview,
      data,
      isPdf,
    } = await parseUpload(form, actor);
    id = randomUUID();
    const folder = (
      { archive: "archives", handbook: "handbooks", score: "scores" } as Record<
        string,
        string
      >
    )[category]!;
    const key = `${folder}/${id}.${ext}`;
    // Reserve an independent, non-public index record before writing to the cloud.
    await repository().reserve({
      id,
      title,
      summary,
      category,
      department,
      year,
      version,
      filename,
      storageKey: key,
      previewStorageKey: preview === "pdf" ? key : undefined,
      previewMode: preview,
      mime: isPdf ? "application/pdf" : "application/octet-stream",
      bytes: data.length,
      createdBy: actor.id,
      sha256: createHash("sha256").update(data).digest("hex"),
      updated: new Date().toISOString(),
    });
    await createDav(process.env).upload(actor, key, data);
    const current = await requireOfficer(request.headers);
    if (
      current.id !== actor.id ||
      !current.admin ||
      current.mode !== "live" ||
      !["all", current.department].includes(department)
    )
      throw new AccessError("ACCESS_DENIED", 403);
    await repository().publish(id, actor.id);
    return Response.json(
      { id },
      { status: 201, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    if (id)
      await repository()
        .fail(id)
        .catch(() => {});
    // An uncertain cloud write is kept private for reconciliation, never automatically deleted.
    return safeError(e);
  }
}
