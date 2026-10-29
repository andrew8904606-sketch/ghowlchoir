import test from "node:test";
import assert from "node:assert/strict";
import { createBailianDocuments } from "../apps/workspace/lib/bailian-documents.mjs";

const policy = () => ({ data: { upload_host: "https://dashscope-file-test.oss-cn-beijing.aliyuncs.com", upload_dir: "dashscope-instant/account/2026-10-28/test", policy: "temporary-policy", signature: "temporary-signature", oss_access_key_id: "temporary-id", expire_in_seconds: 300, max_file_size_mb: 100, x_oss_object_acl: "private", x_oss_forbid_overwrite: "true" } });
function fixture(value = policy()) {
  const calls = [], env = { DASHSCOPE_API_KEY: "long-term-test-secret", BAILIAN_WORKSPACE_ID: "llm-test" };
  const service = createBailianDocuments({ env, now: () => 1000, fetchImpl: async (...args) => { calls.push(args); return Response.json(value); } });
  return { service, calls, env };
}
test("browser grant excludes long-term credentials and server assigns a private, non-overwriting object", async () => {
  const f = fixture(), grant = await f.service.createUpload({ filename: "策划案.docx", bytes: 7343076 });
  assert.equal(f.calls[0][1].headers.Authorization, "Bearer long-term-test-secret");
  assert(!JSON.stringify(grant.upload).includes("long-term-test-secret"));
  assert.equal(grant.upload.fields["x-oss-object-acl"], "private");
  assert.equal(grant.upload.fields["x-oss-forbid-overwrite"], "true");
  assert(!grant.upload.fields.key.includes("策划案"));
  assert.equal(grant.upload.expiresAt, 301000);
  assert.equal(grant.document.expiresAt, 1000 + 48 * 3600000);
});
test("unsupported formats and oversized originals fail before a paid or upload request", async () => {
  const f = fixture();
  await assert.rejects(f.service.createUpload({ filename: "scan.png", bytes: 100 }), { code: "BAILIAN_FILE_TYPE_UNSUPPORTED" });
  await assert.rejects(f.service.createUpload({ filename: "large.pdf", bytes: 101 * 1024 * 1024 }), { code: "BAILIAN_FILE_TOO_LARGE" });
  assert.equal(f.calls.length, 0);
});
test("supplier cannot redirect browser grants to an unrelated host or public ACL", async () => {
  for (const patch of [{ upload_host: "https://attacker.example" }, { upload_host: "https://dashscope-file-test.oss-cn-beijing.aliyuncs.com@attacker.example" }, { x_oss_object_acl: "public-read" }, { max_file_size_mb: 0.00001 }]) {
    const value = policy(); Object.assign(value.data, patch);
    await assert.rejects(fixture(value).service.createUpload({ filename: "test.pdf", bytes: 100 }));
  }
});
test("vendor errors do not expose signed resource URLs or credentials", async () => {
  const service = createBailianDocuments({ env: { DASHSCOPE_API_KEY: "secret" }, fetchImpl: async () => Response.json({ code: "InvalidApiKey", message: "secret oss://private-resource" }, { status: 401 }) });
  await assert.rejects(service.createUpload({ filename: "test.pdf", bytes: 100 }), error => {
    assert.equal(error.vendorCode, "InvalidApiKey");
    assert(!JSON.stringify(error).includes("private-resource"));
    assert(!error.message.includes("secret")); return true;
  });
});
test("independent parser requires its own workspace and does not silently substitute model transcription", async () => {
  const f = fixture(); delete f.env.BAILIAN_WORKSPACE_ID;
  await assert.rejects(f.service.probeParsing({}), { code: "BAILIAN_WORKSPACE_REQUIRED" });
  assert.equal(f.calls.length, 0);
});
test("unopened ParseX service is an explicit blocked prerequisite rather than a model retry", async () => {
  let calls = 0;
  const service = createBailianDocuments({ env: { DASHSCOPE_API_KEY: "secret", BAILIAN_WORKSPACE_ID: "llm-test" }, fetchImpl: async () => {
    calls++; return Response.json({ code: "ParsexServiceNotOpen", message: "service not open" }, { status: 401 });
  } });
  await assert.rejects(service.probeParsing({ url: "oss://dashscope-instant/account/test.pdf", filename: "test.pdf", model: "qwen-doc-turbo", expiresAt: Date.now() + 10000 }), error => {
    assert.equal(error.code, "BAILIAN_PARSE_NOT_ENABLED");
    assert.equal(error.vendorStatus, 401); return true;
  });
  assert.equal(calls, 1);
});
test("parser receives only a reference and explicit text-oriented options", async () => {
  const f = fixture({ data: { biz_id: "parseX-test" } });
  assert.deepEqual(await f.service.probeParsing({ url: "oss://dashscope-instant/account/test.pdf", filename: "test.pdf", model: "qwen-doc-turbo", expiresAt: 999999 }), { id: "parseX-test" });
  const [url, options] = f.calls[0], body = JSON.parse(options.body);
  assert(url.includes("llm-test.cn-beijing.maas.aliyuncs.com"));
  assert.equal(options.headers["X-DashScope-OssResourceResolve"], "enable");
  assert.equal(body.processing.doc_processing_config.image_caption, false);
  assert(Buffer.byteLength(options.body) < 1024);
});
test("oversized vendor responses are bounded instead of loading unlimited parse data", async () => {
  const service = createBailianDocuments({ env: { DASHSCOPE_API_KEY: "secret" }, fetchImpl: async () => new Response(" ".repeat(70000)) });
  await assert.rejects(service.createUpload({ filename: "test.pdf", bytes: 100 }), { code: "BAILIAN_RESPONSE_TOO_LARGE" });
});
