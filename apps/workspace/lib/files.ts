import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Actor } from "./session";
import type { Resource } from "./resources";
import { resourceAllowed, safeStorageKey, AccessError } from "./policy.mjs";
const pending = new Map<string, Promise<Buffer>>();
import { createDav } from "./webdav.mjs";
export async function fileBytes(
  actor: Actor,
  resource: Resource,
  action: "preview" | "download",
) {
  if (!resourceAllowed(actor, resource, action))
    throw new AccessError("ACCESS_DENIED", 403);
  if (actor.mode === "review") {
    if (resource.category === "score")
      return Buffer.from(
        "中大东团 · 本地审查示例\n此文件用于检查“仅下载”行为，不是真实曲谱。\n示例身份无法访问坚果云。\n",
        "utf8",
      );
    return readFile(path.join(process.cwd(), "fixtures", "review.pdf"));
  }
  return fetchDav(
    actor,
    action === "preview" ? resource.previewStorageKey : resource.storageKey,
  );
}
export async function fetchDav(
  actor: Actor,
  key: string | undefined,
): Promise<Buffer> {
  if (!key) throw new AccessError("FILE_NOT_READY", 409);
  // Permission is checked before coalescing even when another officer is fetching this file.
  if (
    actor.mode !== "live" ||
    !actor.isOfficer ||
    !actor.active ||
    !Number.isFinite(Date.parse(actor.validUntil)) ||
    Date.parse(actor.validUntil) <= Date.now()
  )
    throw new AccessError("OFFICER_REQUIRED", 403);
  safeStorageKey(key);
  if (pending.has(key)) return pending.get(key)!;
  const task = createDav(process.env).read(actor, key);
  pending.set(key, task);
  try {
    return await task;
  } finally {
    pending.delete(key);
  }
}
