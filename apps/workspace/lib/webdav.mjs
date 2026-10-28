import { AccessError, officerAllowed, safeStorageKey } from "./policy.mjs";
export const UPLOAD_LIMIT = 4 * 1024 * 1024;
export const DOWNLOAD_LIMIT = 4 * 1024 * 1024;
export async function boundedBytes(body, limit) {
  if (!body) throw new AccessError("EMPTY_FILE", 400);
  const reader = body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new AccessError("FILE_TOO_LARGE", 413);
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}
export function createDav(env, fetcher = fetch) {
  function config(actor) {
    if (actor?.mode !== "live" || !officerAllowed(actor))
      throw new AccessError("OFFICER_REQUIRED", 403);
    const root = env.JIANGUOYUN_ROOT;
    if (
      !env.JIANGUOYUN_USER ||
      !env.JIANGUOYUN_APP_PASSWORD ||
      !root ||
      root.length > 200 ||
      root.split("/").some((p) => !p || p === "." || p === "..") ||
      /[\\%:\x00-\x1f?#]/.test(root)
    )
      throw new AccessError("STORAGE_NOT_CONFIGURED", 503);
    return {
      root: root.split("/").map(encodeURIComponent).join("/"),
      authorization:
        "Basic " +
        Buffer.from(
          env.JIANGUOYUN_USER + ":" + env.JIANGUOYUN_APP_PASSWORD,
        ).toString("base64"),
    };
  }
  async function request(actor, key, method, body, headers = {}, signal) {
    const c = config(actor);
    const encoded = key ? safeStorageKey(key) : "";
    // Virtual prefix used only for registered pre-existing files under the dedicated root.
    const suffix = key ? "/" + (key.startsWith("existing/") ? encoded.slice("existing/".length) : encoded) : "";
    let r;
    try {
      r = await fetcher("https://dav.jianguoyun.com/dav/" + c.root + suffix, {
        method,
        headers: { Authorization: c.authorization, ...headers },
        body,
        redirect: "error",
        cache: "no-store",
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(115000)]) : AbortSignal.timeout(115000),
        ...(body instanceof ReadableStream ? { duplex: "half" } : {}),
      });
    } catch (e) {
      throw new AccessError(e?.name === "TimeoutError" ? "STORAGE_TIMEOUT" : "STORAGE_UNAVAILABLE", 503);
    }
    return r;
  }
  async function ensure(r, allowed = []) {
    if (r.ok || allowed.includes(r.status)) return;
    await r.body?.cancel();
    throw new AccessError(
      r.status === 404
        ? "SOURCE_NOT_FOUND"
        : r.status === 413 ? "PLATFORM_TRANSFER_LIMIT"
        : r.status === 429
          ? "STORAGE_RATE_LIMIT"
          : r.status === 401 || r.status === 403
            ? "STORAGE_AUTH_FAILED"
            : r.status === 507 ? "STORAGE_FULL"
            : r.status === 423 ? "FILE_LOCKED"
            : r.status === 408 || r.status === 504 ? "STORAGE_TIMEOUT"
            : r.status === 412 || r.status === 409
              ? "FILE_CONFLICT"
              : "STORAGE_UNAVAILABLE",
      r.status === 404 ? 404 : r.status === 412 ? 409 : 503,
    );
  }
  return {
    /** @param {object} actor @param {string} key @param {{signal?: AbortSignal, head?: boolean}} options */
    async openDownload(actor, key, { signal, head = false } = {}) {
      const r = await request(actor, key, head ? "HEAD" : "GET", undefined, {}, signal);
      await ensure(r);
      if (!head && !r.body) throw new AccessError("STORAGE_UNAVAILABLE", 503);
      return r;
    },
    async uploadStream(actor, key, body, { bytes, signal } = {}) {
      config(actor);
      safeStorageKey(key);
      if (key.startsWith("existing/")) throw new AccessError("ACCESS_DENIED", 403);
      if (!body || !Number.isSafeInteger(bytes) || bytes <= 0) throw new AccessError("INVALID_INPUT", 400);
      const parts = key.split("/");
      for (let i = 1; i < parts.length; i++) {
        const folder = await request(actor, parts.slice(0, i).join("/"), "MKCOL", undefined, {}, signal);
        await ensure(folder, [405]); await folder.body?.cancel();
      }
      const r = await request(actor, key, "PUT", body, {
        "Content-Type": "application/octet-stream", "Content-Length": String(bytes), "If-None-Match": "*",
      }, signal);
      await ensure(r); await r.body?.cancel();
      return { etag: r.headers.get("etag") };
    },
    async remove(actor, key) {
      const r = await request(actor, key, "DELETE");
      await ensure(r, [404]); await r.body?.cancel();
    },
    async listMetadata(actor, relative = "") {
      if (!actor?.admin) throw new AccessError("ACCESS_DENIED", 403);
      const r = await request(actor, relative ? "existing/" + relative : "", "PROPFIND",
        '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/><d:getcontenttype/><d:getetag/></d:prop></d:propfind>',
        { Depth: "1", "Content-Type": "application/xml; charset=utf-8" });
      await ensure(r);
      if (r.status !== 207) {
        await r.body?.cancel();
        throw new AccessError("INVALID_DIRECTORY_RESPONSE", 503);
      }
      return (await boundedBytes(r.body, 6 * 1024 * 1024)).toString("utf8");
    },
    async check(actor) {
      const r = await request(actor, "", "PROPFIND", undefined, { Depth: "0" });
      await ensure(r);
      await r.body?.cancel();
      return true;
    },
    async confirmRoot(actor) {
      const r = await request(actor, "", "PROPFIND", undefined, { Depth: "0" });
      if (r.status === 404) {
        await r.body?.cancel();
        throw new AccessError("STORAGE_ROOT_NOT_FOUND", 503);
      }
      await ensure(r);
      if (r.status !== 207) {
        await r.body?.cancel();
        throw new AccessError("STORAGE_UNAVAILABLE", 503);
      }
      await r.body?.cancel();
    },
    async read(actor, key) {
      if (!key) throw new AccessError("FILE_NOT_READY", 409);
      const r = await request(actor, key, "GET");
      await ensure(r);
      if (Number(r.headers.get("content-length")) > DOWNLOAD_LIMIT) {
        await r.body?.cancel();
        throw new AccessError("FILE_TOO_LARGE", 413);
      }
      return boundedBytes(r.body, DOWNLOAD_LIMIT);
    },
    async upload(actor, key, bytes) {
      if (!actor.admin) throw new AccessError("ACCESS_DENIED", 403);
      config(actor);
      safeStorageKey(key);
      if (key.startsWith("existing/")) throw new AccessError("ACCESS_DENIED", 403);
      if (!bytes.length || bytes.length > UPLOAD_LIMIT)
        throw new AccessError("FILE_TOO_LARGE", 413);
      // The dedicated root must already exist; only create directories below it.
      const parts = key.split("/");
      for (let i = 1; i < parts.length; i++) {
        const r = await request(actor, parts.slice(0, i).join("/"), "MKCOL");
        await ensure(r, [405]);
        await r.body?.cancel();
      }
      const r = await request(actor, key, "PUT", new Uint8Array(bytes), {
        "Content-Type": "application/octet-stream",
        "If-None-Match": "*",
      });
      await ensure(r);
      await r.body?.cancel();
    },
  };
}
