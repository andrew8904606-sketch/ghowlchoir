import { randomUUID } from "node:crypto";
import { AccessError } from "./policy.mjs";

const API = "https://dashscope.aliyuncs.com/api/v1";
const MODEL = "qwen-doc-turbo";
const MAX_FILE_BYTES = 100 * 1024 * 1024;

async function readJson(response, maxBytes) {
  if (!response.body) throw new AccessError("BAILIAN_INVALID_RESPONSE", 502);
  const reader = response.body.getReader(), parts = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new AccessError("BAILIAN_RESPONSE_TOO_LARGE", 502);
      parts.push(Buffer.from(value));
    }
    try { return JSON.parse(Buffer.concat(parts).toString("utf8")); }
    catch { throw new AccessError("BAILIAN_INVALID_RESPONSE", 502); }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// Only the service adapter holds the long-term key. Returned upload fields are
// short-lived supplier credentials. This module is not an execution scheduler.
export function createBailianDocuments({ env = process.env, fetchImpl = fetch, now = Date.now } = {}) {
  async function request(url, body, { resolveResource = false, maxBytes = 65536 } = {}) {
    if (!env.DASHSCOPE_API_KEY?.trim()) throw new AccessError("BAILIAN_NOT_CONFIGURED", 503);
    let response;
    try {
      response = await fetchImpl(url, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          Authorization: `Bearer ${env.DASHSCOPE_API_KEY}`,
          "Content-Type": "application/json",
          ...(resolveResource ? { "X-DashScope-OssResourceResolve": "enable" } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        // Do not bind processing to the browser's request AbortSignal.
        signal: AbortSignal.timeout(90000), redirect: "error",
      });
    } catch (error) {
      throw new AccessError(error.name === "TimeoutError" ? "BAILIAN_TIMEOUT" : "BAILIAN_UNAVAILABLE", 503);
    }
    const data = await readJson(response, maxBytes);
    if (!response.ok || data.code && data.code !== "Success") {
      const code = data.code === "ParsexServiceNotOpen" ? "BAILIAN_PARSE_NOT_ENABLED"
        : response.status === 429 ? "BAILIAN_RATE_LIMIT" : "BAILIAN_REQUEST_FAILED";
      const error = new AccessError(code, code === "BAILIAN_PARSE_NOT_ENABLED" ? 503 : 502);
      // Never forward vendor messages, signed URLs, or credentials to the UI.
      error.vendorStatus = response.status;
      error.vendorCode = /^[a-zA-Z0-9_.-]{1,100}$/.test(data.code || "") ? data.code : null;
      throw error;
    }
    return data;
  }
  function parseEndpoint(action) {
    const workspace = env.BAILIAN_WORKSPACE_ID;
    if (!/^[a-zA-Z0-9-]{1,100}$/.test(workspace || "")) throw new AccessError("BAILIAN_WORKSPACE_REQUIRED", 503);
    return `https://${workspace}.cn-beijing.maas.aliyuncs.com/api/v2/apps/parse-x/parse/${action}`;
  }
  return {
    async createUpload({ filename, bytes }) {
      const extension = typeof filename === "string" && filename.match(/\.(pdf|docx)$/i)?.[1].toLowerCase();
      if (!extension || filename.length > 200 || /[\\/\x00-\x1f]/.test(filename)) throw new AccessError("BAILIAN_FILE_TYPE_UNSUPPORTED", 415);
      if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > MAX_FILE_BYTES) throw new AccessError("BAILIAN_FILE_TOO_LARGE", 413);
      const { data } = await request(`${API}/uploads?action=getPolicy&model=${MODEL}`);
      if (!data) throw new AccessError("BAILIAN_INVALID_RESPONSE", 502);
      let host;
      try { host = new URL(data.upload_host); } catch { throw new AccessError("BAILIAN_INVALID_RESPONSE", 502); }
      if (host.protocol !== "https:" || !/^dashscope-file[-a-z0-9]*\.oss-cn-beijing\.aliyuncs\.com$/.test(host.hostname) ||
          host.username || host.password || host.port || host.search || host.hash || host.pathname !== "/")
        throw new AccessError("BAILIAN_UPLOAD_HOST_INVALID", 502);
      const required = ["policy", "signature", "oss_access_key_id", "upload_dir"];
      if (required.some(k => typeof data[k] !== "string" || !data[k] || data[k].length > 32768) ||
          !/^dashscope-instant\/[a-zA-Z0-9/_-]+$/.test(data.upload_dir) || data.upload_dir.split("/").includes("..") ||
          data.x_oss_object_acl !== "private" || String(data.x_oss_forbid_overwrite) !== "true")
        throw new AccessError("BAILIAN_INVALID_RESPONSE", 502);
      const ttl = Number(data.expire_in_seconds), maxMB = Number(data.max_file_size_mb);
      if (!Number.isFinite(ttl) || ttl <= 0 || ttl > 3600 || !Number.isFinite(maxMB) || maxMB <= 0)
        throw new AccessError("BAILIAN_INVALID_RESPONSE", 502);
      if (bytes > maxMB * 1024 * 1024) throw new AccessError("BAILIAN_FILE_TOO_LARGE", 413);
      const objectName = `${randomUUID()}.${extension}`, key = `${data.upload_dir}/${objectName}`;
      return {
        // Keep this server-side and associate it with the exact file version.
        document: { url: `oss://${key}`, model: MODEL, filename, bytes, expiresAt: now() + 48 * 3600000 },
        upload: { url: host.href, method: "POST", objectName, expiresAt: now() + ttl * 1000,
          fields: { OSSAccessKeyId: data.oss_access_key_id, Signature: data.signature, policy: data.policy, key,
            "x-oss-object-acl": "private", "x-oss-forbid-overwrite": "true", success_action_status: "200" } },
      };
    },
    // ParseX is kept behind an explicit compatibility gate. The temporary
    // document-model resource is not assumed to work with this distinct service.
    async probeParsing(document) {
      const endpoint = parseEndpoint("submit");
      if (document?.model !== MODEL || !/^oss:\/\/dashscope-instant\/[a-zA-Z0-9/_-]+\.(pdf|docx)$/.test(document.url || ""))
        throw new AccessError("BAILIAN_DOCUMENT_INVALID", 400);
      if (!(document.expiresAt > now())) throw new AccessError("BAILIAN_DOCUMENT_EXPIRED", 409);
      const response = await request(endpoint, {
        file_url: document.url, file_name: document.filename,
        processing: { doc_processing_config: { head_foot: false, layout_position: false, image_caption: false } },
        output: { output_file_format: ["markdown"], layout_table_format: "markdown" },
      }, { resolveResource: true });
      const id = response.data?.biz_id;
      if (typeof id !== "string" || !id || id.length > 200) throw new AccessError("BAILIAN_PARSE_JOB_MISSING", 502);
      return { id };
    },
    async parsingResult(id, start = 0, size = 50) {
      if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,200}$/.test(id) || !Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(size) || size < 1 || size > 100)
        throw new AccessError("BAILIAN_PARSE_JOB_INVALID", 400);
      const response = await request(parseEndpoint("result"), { biz_id: id, step_start: start, step_size: size }, { maxBytes: 2 * 1024 * 1024 });
      if (!["init", "processing", "success", "failed"].includes(response.data?.status)) throw new AccessError("BAILIAN_INVALID_RESPONSE", 502);
      return response.data;
    },
  };
}
