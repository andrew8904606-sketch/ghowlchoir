import COS from "cos-nodejs-sdk-v5";
import STS from "qcloud-cos-sts";
import { AccessError, officerAllowed, safeStorageKey } from "./policy.mjs";
import { cosOrigin } from "./cos-public.mjs";
import { boundedBytes } from "./webdav.mjs";

export function createCos(env = process.env, { fetcher = fetch, grant = options => STS.getCredential(options) } = {}) {
  const origin = cosOrigin(env);
  function settings() {
    if (!origin || !env.COS_SECRET_ID || !env.COS_SECRET_KEY) throw new AccessError("COS_NOT_CONFIGURED", 503);
    return { Bucket: env.COS_BUCKET, Region: env.COS_REGION };
  }
  function actorAllowed(actor) {
    if (actor?.mode !== "live" || !officerAllowed(actor)) throw new AccessError("OFFICER_REQUIRED", 403);
    settings();
  }
  function keyAllowed(key) {
    safeStorageKey(key);
    if (!/^archives\/(?:incoming\/)?[a-f0-9-]{36}\.[a-z0-9]{1,8}$/.test(key)) throw new AccessError("INVALID_STORAGE_KEY", 400);
  }
  function assertLocation(resource) {
    settings();
    if (resource.storageProvider !== "cos" || resource.storageBucket !== env.COS_BUCKET || resource.storageRegion !== env.COS_REGION)
      throw new AccessError("COS_LOCATION_MISMATCH", 503);
    keyAllowed(resource.storageKey);
  }
  function ttl(name) {
    const value = Number(env[name] || 1800);
    if (!Number.isInteger(value) || value < 60 || value > 3600) throw new AccessError("COS_NOT_CONFIGURED", 503);
    return value;
  }
  function client(credentials) {
    return new COS(credentials || { SecretId: env.COS_SECRET_ID, SecretKey: env.COS_SECRET_KEY, Protocol: "https:" });
  }
  async function signed(method, key, { query, headers, credentials, expires = 60 } = {}) {
    if (!key) {
      settings();
      const url = new URL(origin + "/");
      const auth = COS.getAuthorization({ SecretId: env.COS_SECRET_ID, SecretKey: env.COS_SECRET_KEY,
        Method: method, Pathname: "/", Query: query || {}, Headers: { host: url.host }, Expires: expires });
      for (const [name, value] of Object.entries(query || {})) url.searchParams.set(name, String(value));
      for (const [name, value] of new URLSearchParams(auth)) url.searchParams.set(name, value);
      return url.toString();
    }
    const value = await new Promise((resolve, reject) => client(credentials).getObjectUrl({
      ...settings(), Key: key, Method: method, Protocol: "https:", Sign: true,
      Query: query, Headers: headers, Expires: expires,
    }, (error, result) => error ? reject(error) : resolve(result.Url)));
    if (new URL(value).origin !== origin) throw new AccessError("COS_NOT_CONFIGURED", 503);
    return value;
  }
  async function request(method, key = "", query, headers) {
    let response;
    try {
      response = await fetcher(await signed(method, key, { query, headers }), {
        method, headers, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(20000),
      });
    } catch (error) {
      if (error instanceof AccessError) throw error;
      throw new AccessError(error?.name === "TimeoutError" ? "COS_TIMEOUT" : "COS_UNAVAILABLE", 503);
    }
    return response;
  }
  async function ensure(response, allowed = []) {
    if (response.ok || allowed.includes(response.status)) return;
    await response.body?.cancel();
    const code = response.status === 404 ? "SOURCE_NOT_FOUND" : response.status === 401 || response.status === 403 ? "COS_AUTH_FAILED"
      : response.status === 429 ? "COS_RATE_LIMIT" : response.status === 408 || response.status === 504 ? "COS_TIMEOUT" : "COS_UNAVAILABLE";
    throw new AccessError(code, response.status === 404 ? 404 : 503);
  }
  async function bucketText(query) {
    const response = await request("GET", "", query);
    if (response.status === 404) { await response.body?.cancel(); throw new AccessError("COS_BUCKET_NOT_FOUND", 503); }
    await ensure(response);
    const text = await response.text();
    if (Buffer.byteLength(text) > 65536) throw new AccessError("COS_CONFIG_UNSAFE", 503);
    return text;
  }
  return {
    settings, assertLocation,
    uploadTtl() { return ttl("COS_UPLOAD_TTL_SECONDS"); },
    async check(actor) {
      actorAllowed(actor);
      // Versioning disables COS's forbid-overwrite header. Public grants must not be accepted.
      const [versioning, acl] = await Promise.all([bucketText({ versioning: "" }), bucketText({ acl: "" })]);
      if (!/<VersioningConfiguration(?:\s|\/?>)/.test(versioning) || !/<AccessControlPolicy(?:\s|>)/.test(acl) ||
          /<Status>\s*(Enabled|Suspended)\s*<\/Status>/i.test(versioning) || /AllUsers|AuthenticatedUsers/i.test(acl))
        throw new AccessError("COS_CONFIG_UNSAFE", 503);
    },
    async authorizeUpload(actor, key, bytes, expiresAt) {
      actorAllowed(actor); keyAllowed(key);
      if (!key.startsWith("archives/incoming/")) throw new AccessError("INVALID_STORAGE_KEY", 400);
      if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > 5 * 1024 ** 3) throw new AccessError("COS_FILE_TOO_LARGE", 413);
      const seconds = Math.floor((expiresAt - Date.now()) / 1000);
      if (seconds < 30 || seconds > 3600) throw new AccessError("UPLOAD_EXPIRED", 409);
      await this.check(actor);
      const split = env.COS_BUCKET.lastIndexOf("-"), appId = env.COS_BUCKET.slice(split + 1), bucket = env.COS_BUCKET.slice(0, split);
      let temporary, timer;
      try {
        temporary = await Promise.race([
          grant({ secretId: env.COS_SECRET_ID, secretKey: env.COS_SECRET_KEY, region: env.COS_REGION,
            durationSeconds: Math.max(1800, seconds),
            policy: { version: "2.0", statement: [{ effect: "allow", action: ["name/cos:PutObject"],
              resource: [`qcs::cos:${env.COS_REGION}:uid/${appId}:prefix//${appId}/${bucket}/${key}`],
              condition: { numeric_less_than_equal: { "cos:content-length": bytes } },
            }] },
          }),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new AccessError("COS_TIMEOUT", 503)), 20000); timer.unref?.(); }),
        ]);
      } catch (error) { throw error instanceof AccessError ? error : new AccessError("COS_AUTH_FAILED", 503); }
      finally { clearTimeout(timer); }
      const c = temporary?.credentials;
      if (!c?.tmpSecretId || !c?.tmpSecretKey || !c?.sessionToken || !Number.isFinite(temporary.expiredTime))
        throw new AccessError("COS_AUTH_FAILED", 503);
      const expires = Math.min(Math.floor((expiresAt - Date.now()) / 1000), temporary.expiredTime - Math.floor(Date.now() / 1000));
      if (expires < 1) throw new AccessError("UPLOAD_EXPIRED", 409);
      const headers = { "Content-Type": "application/octet-stream", "x-cos-forbid-overwrite": "true" };
      const url = await signed("PUT", key, { headers, expires, credentials: {
        SecretId: c.tmpSecretId, SecretKey: c.tmpSecretKey, SecurityToken: c.sessionToken, Protocol: "https:",
      } });
      return { url, headers, expiresAt };
    },
    async promote(actor, source, target, etag) {
      actorAllowed(actor); assertLocation(source); assertLocation(target);
      if (!source.storageKey.startsWith("archives/incoming/") || target.storageKey.includes("/incoming/") || !etag)
        throw new AccessError("INVALID_STORAGE_KEY", 400);
      const headers = { "x-cos-copy-source": new URL(origin).host + "/" + source.storageKey,
        "x-cos-copy-source-if-match": etag, "x-cos-forbid-overwrite": "true" };
      const response = await request("PUT", target.storageKey, undefined, headers);
      if (response.status === 409 || response.status === 412) {
        await response.body?.cancel();
        const existing = await this.head(actor, target);
        if (existing.etag !== etag) throw new AccessError("FILE_CHANGED", 409);
        return existing;
      }
      await ensure(response);
      // CopyObject may return an XML error inside an HTTP 200 response.
      const text = await response.text();
      if (!/<CopyObjectResult(?:\s|>)/.test(text) || /<Error(?:\s|>)/.test(text)) throw new AccessError("COS_UNAVAILABLE", 503);
      const copied = await this.head(actor, target);
      if (copied.etag !== etag) throw new AccessError("FILE_CHANGED", 409);
      return copied;
    },
    async head(actor, resource) {
      actorAllowed(actor); assertLocation(resource);
      const response = await request("HEAD", resource.storageKey);
      await ensure(response); await response.body?.cancel();
      const bytes = Number(response.headers.get("content-length")), etag = response.headers.get("etag");
      if (!Number.isSafeInteger(bytes) || bytes <= 0 || !etag) throw new AccessError("COS_UNAVAILABLE", 503);
      return { bytes, etag };
    },
    async confirmBucket(actor) {
      actorAllowed(actor);
      const response = await request("HEAD");
      if (response.status === 404) { await response.body?.cancel(); throw new AccessError("COS_BUCKET_NOT_FOUND", 503); }
      await ensure(response); await response.body?.cancel();
    },
    async downloadUrl(actor, resource) {
      actorAllowed(actor); assertLocation(resource);
      const name = encodeURIComponent(resource.filename).replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
      return signed("GET", resource.storageKey, { expires: ttl("COS_DOWNLOAD_TTL_SECONDS"), query: {
        "response-content-disposition": `attachment; filename="document"; filename*=UTF-8''${name}`,
        "response-content-type": "application/octet-stream", "response-cache-control": "private, no-store",
      } });
    },
    async readDocument(actor,resource) {
      actorAllowed(actor);assertLocation(resource);
      if(resource.bytes>100*1024*1024)throw new AccessError("DOCUMENT_TOO_LARGE",413);
      const response=await request("GET",resource.storageKey);await ensure(response);
      return new Uint8Array(await boundedBytes(response.body,100*1024*1024));
    },
    async remove(actor, resource) {
      actorAllowed(actor); assertLocation(resource);
      const response = await request("DELETE", resource.storageKey);
      await ensure(response, [404]); await response.body?.cancel();
    },
  };
}
