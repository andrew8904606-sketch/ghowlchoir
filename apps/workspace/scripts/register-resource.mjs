import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { repository } from "../lib/repository.mjs";
import { identity } from "../lib/identity.mjs";
import { safeStorageKey, resourceAllowed } from "../lib/policy.mjs";
try {
  process.loadEnvFile(".env.local");
} catch {}
try {
  // Registration must use an actual, current officer session; never a free-form actor ID.
  const actor = await identity().session(process.env.CHOIR_ADMIN_SESSION);
  if (!actor.admin) throw new Error("ADMIN_REQUIRED");
  const r = JSON.parse(await readFile(process.argv[2], "utf8"));
  for (const field of [
    "title",
    "summary",
    "department",
    "year",
    "version",
    "filename",
    "storageKey",
  ])
    if (typeof r[field] !== "string" || !r[field] || r[field].length > 2000)
      throw new Error("INVALID_RESOURCE");
  if (
    !["archive", "handbook", "score"].includes(r.category) ||
    !["all", actor.department].includes(r.department) ||
    !["pdf", "none"].includes(r.previewMode) ||
    !Number.isSafeInteger(r.bytes) ||
    r.bytes < 1 ||
    r.bytes > 4 * 1024 * 1024
  )
    throw new Error("INVALID_RESOURCE");
  safeStorageKey(r.storageKey);
  if (r.previewStorageKey) safeStorageKey(r.previewStorageKey);
  if (
    r.category === "score" &&
    (r.previewMode !== "none" || r.previewStorageKey)
  )
    throw new Error("SCORE_PREVIEW_FORBIDDEN");
  if (r.previewMode === "pdf" && !r.previewStorageKey)
    throw new Error("PREVIEW_SOURCE_REQUIRED");
  const id = randomUUID();
  await repository().reserve({ ...r, id, updated: new Date().toISOString() });
  await repository().publish(id, actor.id);
  console.log("Resource indexed:", id);
} catch {
  console.error(
    "Registration failed. Check active admin session, metadata and Blob configuration.",
  );
  process.exitCode = 1;
}
