import test from "node:test";
import assert from "node:assert/strict";
import {
  createDav,
  boundedBytes,
  UPLOAD_LIMIT,
} from "../apps/workspace/lib/webdav.mjs";
const actor = {
  id: "a",
  active: true,
  isOfficer: true,
  admin: true,
  mode: "live",
  validUntil: "2099-01-01",
};
const env = {
  JIANGUOYUN_USER: "test@example.org",
  JIANGUOYUN_APP_PASSWORD: "test-password",
  JIANGUOYUN_ROOT: "合唱团/官网资料",
};
test("WebDAV rejects anonymous, review, expired and non-admin writes before network", async () => {
  let calls = 0;
  const dav = createDav(env, async () => {
    calls++;
    return new Response("ok");
  });
  for (const a of [
    null,
    { ...actor, mode: "review" },
    { ...actor, isOfficer: false },
    { ...actor, validUntil: "invalid" },
    { ...actor, validUntil: "2000-01-01" },
  ])
    await assert.rejects(dav.read(a, "archives/a.pdf"));
  await assert.rejects(
    dav.upload({ ...actor, admin: false }, "archives/a.pdf", Buffer.from("a")),
  );
  assert.equal(calls, 0);
});
test("WebDAV root and object path cannot escape scope", async () => {
  let calls = 0;
  const fetcher = async () => {
    calls++;
    return new Response("ok");
  };
  for (const root of ["../private", "/private", "a%2fb", "a?x", "a#x"])
    await assert.rejects(
      createDav({ ...env, JIANGUOYUN_ROOT: root }, fetcher).check(actor),
    );
  for (const key of [
    "archives/../a",
    "scores/%2e%2e/a",
    "https://evil.test",
    "outside/a",
  ])
    await assert.rejects(createDav(env, fetcher).read(actor, key));
  assert.equal(calls, 0);
});
test("cloud upload uses encoded path, HTTPS, application credential, no overwrite and no redirects", async () => {
  const calls = [];
  const dav = createDav(env, async (url, options) => {
    calls.push({ url, options });
    return new Response(null, { status: 201 });
  });
  await dav.upload(actor, "archives/unique.pdf", Buffer.from("%PDF-test"));
  assert.deepEqual(
    calls.map((c) => c.options.method),
    ["MKCOL", "PUT"],
  );
  assert.equal(calls[1].options.headers["If-None-Match"], "*");
  assert.equal(calls[1].options.redirect, "error");
  assert.match(calls[1].url, /^https:\/\/dav\.jianguoyun\.com\/dav\/%/);
  assert.equal(
    calls[1].options.headers.Authorization,
    "Basic " + Buffer.from("test@example.org:test-password").toString("base64"),
  );
});
test("failure statuses are sanitized; no secret response body leaks", async () => {
  for (const [status, code] of [
    [401, "STORAGE_AUTH_FAILED"],
    [429, "STORAGE_RATE_LIMIT"],
    [404, "SOURCE_NOT_FOUND"],
    [412, "FILE_CONFLICT"],
    [403, "STORAGE_AUTH_FAILED"],
    [409, "FILE_CONFLICT"],
    [423, "FILE_LOCKED"],
    [507, "STORAGE_FULL"],
    [504, "STORAGE_TIMEOUT"],
  ]) {
    const dav = createDav(
      env,
      async () => new Response("secret upstream contents", { status }),
    );
    await assert.rejects(
      dav.read(actor, "archives/a.pdf"),
      (e) => e.code === code && !e.message.includes("secret"),
    );
  }
});
test("bounded upload rejects actual streamed overflow, not just Content-Length", async () => {
  await assert.rejects(
    boundedBytes(new Response("123456").body, 5),
    (e) => e.status === 413,
  );
  let calls = 0;
  await assert.rejects(
    createDav(env, async () => {
      calls++;
      return new Response();
    }).upload(actor, "archives/a.pdf", Buffer.alloc(UPLOAD_LIMIT + 1)),
  );
  assert.equal(calls, 0);
});
test("WebDAV file fetch and root probe return only expected content", async () => {
  const calls = [];
  const dav = createDav(env, async (u, o) => {
    calls.push(o);
    return new Response("%PDF-test", { status: 200 });
  });
  assert.equal(
    (await dav.read(actor, "archives/a.pdf")).toString(),
    "%PDF-test",
  );
  await dav.check(actor);
  assert.equal(calls[1].method, "PROPFIND");
  assert.equal(calls[1].headers.Depth, "0");
});
test("native downloads return an unread stream even above the legacy 4MiB buffer limit", async () => {
  let pulled = 0, cancelled = false;
  const body = new ReadableStream({ pull(controller) { pulled++; controller.enqueue(new Uint8Array(1024)); }, cancel() { cancelled = true; } }, { highWaterMark: 0 });
  const dav = createDav(env, async () => new Response(body, { headers: { "Content-Length": String(8 * 1024 * 1024) } }));
  const response = await dav.openDownload(actor, "archives/large.pdf");
  assert.equal(pulled, 0);
  const reader = response.body.getReader();
  assert.equal((await reader.read()).value.byteLength, 1024);
  assert.equal(pulled, 1);
  await reader.cancel(); assert(cancelled);
});
test("stream upload supports regular officers without a full-file buffer", async () => {
  let uploaded;
  const dav = createDav(env, async (_url, options) => {
    if (options.method === "PUT") {
      assert(options.body instanceof ReadableStream);
      assert.equal(options.headers["Content-Length"], "4");
      assert.equal(options.duplex, "half");
      uploaded = await new Response(options.body).text();
    }
    return new Response(null, { status: 201 });
  });
  await dav.uploadStream({ ...actor, admin: false }, "archives/test.mid", new Response("midi").body, { bytes: 4 });
  assert.equal(uploaded, "midi");
});
import { parseUpload } from "../apps/workspace/lib/upload-input.mjs";
function form(options = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries({
    title: "Test PDF",
    summary: "Test",
    year: "2026",
    version: "v1",
    category: "archive",
    department: "operations",
    previewMode: "pdf",
    ...options,
  }))
    f.set(k, v);
  f.set("file", new File(["%PDF-1.7\nTest"], "test.pdf"));
  return f;
}
test("upload validation protects score previews, department scope and PDF signatures", async () => {
  const a = { department: "operations" };
  await assert.rejects(
    parseUpload(form({ category: "score" }), a),
    (e) => e.code === "SCORE_PREVIEW_FORBIDDEN",
  );
  await assert.rejects(
    parseUpload(form({ department: "training" }), a),
    (e) => e.code === "INVALID_SCOPE",
  );
  const fake = form();
  fake.set("file", new File(["not a PDF"], "fake.pdf"));
  await assert.rejects(parseUpload(fake, a), (e) => e.code === "INVALID_PDF");
  const exe = form({ previewMode: "none" });
  exe.set("file", new File(["test"], "run.exe"));
  await assert.rejects(
    parseUpload(exe, a),
    (e) => e.code === "FILE_TYPE_NOT_ALLOWED",
  );
  const pdf = await parseUpload(form(), a);
  assert.equal(pdf.isPdf, true);
  assert.equal(pdf.filename, "test.pdf");
  const score = await parseUpload(
    form({ category: "score", previewMode: "none" }),
    a,
  );
  assert.equal(score.preview, "none");
});
