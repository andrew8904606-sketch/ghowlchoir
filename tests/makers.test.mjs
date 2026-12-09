import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createStore } from "../apps/workspace/lib/store.mjs";
import { createRepository } from "../apps/workspace/lib/repository.mjs";
import { createIdentity } from "../apps/workspace/lib/identity.mjs";
async function fixture() {
  const dir = await mkdtemp(path.join(tmpdir(), "choir-makers-test-"));
  const env = {
    NODE_ENV: "test",
    CHOIR_STORAGE: "local",
    CHOIR_LOCAL_DATA: dir,
    BETTER_AUTH_SECRET: "test-only-secret-do-not-use-for-production-0123456789",
  };
  return { dir, env, s: createStore(env) };
}
test("encrypted local adapter persists across instances and rejects wrong keys/production fallback", async () => {
  const { dir, env, s } = await fixture();
  await s.put("test/a", { secret: "private-payload" });
  const raw = await readFile(path.join(dir, "test/a.json"), "utf8");
  assert(!raw.includes("private-payload"));
  assert.deepEqual(await createStore(env).get("test/a"), {
    secret: "private-payload",
  });
  assert.deepEqual(await s.list("test"), ["test/a"]);
  await assert.rejects(
    createStore({ ...env, BETTER_AUTH_SECRET: "wrong-key".repeat(8) }).get(
      "test/a",
    ),
  );
  assert.throws(() => createStore({ ...env, NODE_ENV: "production" }));
  await assert.rejects(s.get("../secrets"));
});
test("withdrawal wins over concurrent/stale publication and survives restart", async () => {
  const { s, env } = await fixture(),
    r = createRepository(s);
  const row = {
    id: "test-resource",
    department: "all",
    previewMode: "pdf",
    updated: new Date().toISOString(),
  };
  await r.reserve(row);
  assert.equal((await r.get(row.id)).status, "draft");
  await Promise.all([r.publish(row.id, "admin"), r.withdraw(row.id, "admin")]);
  await r.publish(row.id, "stale-upload");
  await r.fail(row.id);
  assert.equal(
    (await createRepository(createStore(env)).get(row.id)).status,
    "withdrawn",
  );
  assert.equal((await r.list()).length, 1);
});
test("password-only login rejects wrong credentials; logout and revocation survive other instances", async () => {
  const { s, env } = await fixture();
  const auth = createIdentity(s);
  const enrollment = await auth.provision({
    email: "officer@example.test",
    username: "testofficer",
    password: "Test-password-928!!",
    name: "Test Officer",
    department: "operations",
    validUntil: "2099-01-01",
    admin: true,
  });
  assert(!("totpSecret" in (await s.get("officers/" + enrollment.id))));
  await assert.rejects(auth.login("officer@example.test", "wrong"));
  await assert.rejects(auth.login("unknown@example.test", "Test-password-928!!"));
  const token = await auth.login(
    "TESTOFFICER",
    "Test-password-928!!",
  );
  const second = createIdentity(createStore(env));
  assert.equal((await second.session(token)).id, enrollment.id);
  await assert.rejects(auth.provision({ email: "other@example.test", username: "testofficer", password: "Test-password-928!!", name: "Other", department: "operations", validUntil: "2099-01-01" }), /USERNAME_EXISTS/);
  assert(!("totpSecret" in (await second.session(token))));
  await auth.logout(token);
  await assert.rejects(second.session(token));
  const next = await auth.login(
    "officer@example.test",
    "Test-password-928!!",
  );
  await second.revoke("officer@example.test");
  await assert.rejects(auth.session(next));
  await assert.rejects(
    auth.login("officer@example.test", "Test-password-928!!"),
  );
});
test("expired sessions and officer terms fail closed", async () => {
  const { s } = await fixture();
  const { createHash } = await import("node:crypto");
  const token = "a".repeat(64);
  await s.put("sessions/" + createHash("sha256").update(token).digest("hex"), {
    officerId: "test",
    expires: Date.now() - 1,
  });
  await assert.rejects(createIdentity(s).session(token));
});
test("unknown logins leave no durable attempts and account aliases share the same limit", async (t) => {
  const { s, env } = await fixture();
  const auth = createIdentity(s);
  const password = "Test-password-928!!";
  const { id } = await auth.provision({
    email: "officer@example.test",
    username: "testofficer",
    password,
    name: "Test Officer",
    department: "operations",
    validUntil: "2099-01-01",
  });
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  const denied = { code: "LOGIN_FAILED", status: 401 };
  await assert.rejects(auth.login("unknown@example.test", password), denied);
  assert.deepEqual(await s.list("login-attempts"), []);
  const bucket = "login-attempts/" + id + "/" + Math.floor(now / 300000);
  for (let i = 0; i < 9; i++) await s.put(bucket + "/attempt-" + i, { at: now });
  await assert.rejects(auth.login("officer@example.test", "wrong"), denied);
  const second = createIdentity(createStore(env));
  await assert.rejects(second.login("TESTOFFICER", password), denied);
  assert.equal((await s.list(bucket)).length, 10);
});
