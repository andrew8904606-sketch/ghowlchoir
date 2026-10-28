import test from "node:test";
import assert from "node:assert/strict";
import { fileFeedback, responseFeedback } from "../apps/workspace/lib/file-feedback.mjs";
import { createRepository } from "../apps/workspace/lib/repository.mjs";
import { resourceAllowed } from "../apps/workspace/lib/policy.mjs";
test("upstream errors become actionable messages without reflecting raw upstream content", async () => {
  for (const code of ["STORAGE_AUTH_FAILED", "SOURCE_NOT_FOUND", "STORAGE_RATE_LIMIT", "STORAGE_TIMEOUT", "STORAGE_FULL", "FILE_LOCKED", "CREDENTIAL_ERROR"]) {
    const n = await responseFeedback(Response.json({ code, message: "secret upstream message", requestId: "775777be-0a62-463f-aada-83380c1950c8" }, { status: 503 }));
    assert(n.title && n.message); assert(!n.message.includes("secret")); assert(n.requestId);
  }
  assert((await responseFeedback(new Response("gateway failure", { status: 401 }))).login);
  assert.equal(fileFeedback("UNKNOWN", "<script>").requestId, "");
  assert.match(fileFeedback("CREDENTIAL_ERROR").title, /索引/);
});
test("platform rejects oversized bodies before application error handling", async () => {
  const responses = [
    new Response("<html>RequestTooLarge</html>", { status: 413 }),
    Response.json({ code: 1, errorMessage: "RequestTooLarge" }, { status: 413 }),
    Response.json({ code: "CLOUD_FUNCTION_PAYLOAD_TOO_LARGE", message: "private upstream content" }, { status: 413 }),
    Response.json({ code: "CLOUD_FUNCTION_RESPONSE_PAYLOAD_TOO_LARGE" }, { status: 500 }),
  ];
  for (const response of responses) {
    const feedback = await responseFeedback(response);
    assert.match(feedback.title, /大小限制/);
    assert.match(feedback.message, /重复重试无法解决/);
    assert(!feedback.message.includes("private upstream content"));
    assert(!feedback.message.includes("4 MB"));
  }
});
test("sync hides removed sources, restores returned sources and never republishes withdrawals", async () => {
  const values = new Map();
  const s = { get: async k => values.get(k), put: async (k, v) => values.set(k, structuredClone(v)), list: async p => [...values.keys()].filter(k => k.startsWith(p + "/")) };
  const repo = createRepository(s);
  const row = { id: "imported", source: "jianguoyun-import", department: "private", allowedUsers: ["admin"], bytes: 42, updated: "2026-10-22" };
  await repo.reserve(row); await repo.publish(row.id, "admin");
  await repo.syncImported(row.id, { sourceMissing: true }, "admin");
  assert.equal((await repo.get(row.id)).status, "source-missing");
  assert(!resourceAllowed({ active: true, isOfficer: true, validUntil: "2099-01-01", id: "admin" }, await repo.get(row.id), "download"));
  await repo.syncImported(row.id, { sourceMissing: false, bytes: 5 * 1024 * 1024 }, "admin");
  assert.equal((await repo.get(row.id)).status, "published");
  assert((await repo.get(row.id)).transferBlocked);
  assert.deepEqual((await repo.get(row.id)).allowedUsers, ["admin"]);
  await repo.withdraw(row.id, "admin");
  await repo.syncImported(row.id, { sourceMissing: false, bytes: 42 }, "admin");
  assert.equal((await repo.get(row.id)).status, "withdrawn");
  await repo.reserve({ ...row, id: "upload", source: "website-upload" });
  await assert.rejects(repo.syncImported("upload", { sourceMissing: true }, "admin"));
});
