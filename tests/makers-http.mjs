import { spawn, spawnSync } from "node:child_process";
import { mkdir, mkdtemp } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { createStore } from "../apps/workspace/lib/store.mjs";
import { createIdentity } from "../apps/workspace/lib/identity.mjs";
import { createRepository } from "../apps/workspace/lib/repository.mjs";
const root = process.cwd(),
  base = "http://127.0.0.1:4184";
await mkdir(".qa", { recursive: true });
const dir = await mkdtemp(path.join(root, ".qa", "makers-http-"));
const env = {
  ...process.env,
  NODE_ENV: "development",
  CHOIR_TEST_BUILD: "1",
  NEXT_TELEMETRY_DISABLED: "1",
  CHOIR_STORAGE: "local",
  CHOIR_LOCAL_DATA: dir,
  LOCAL_REVIEW: "false",
  BETTER_AUTH_URL: base,
  BETTER_AUTH_SECRET: "isolated-http-test-secret-not-for-production-1234567890",
  JIANGUOYUN_USER: "",
  JIANGUOYUN_APP_PASSWORD: "",
  MAKERS_PROJECT_ID: "",
  MAKERS_API_TOKEN: "",
};
const storage = createStore(env),
  ident = createIdentity(storage),
  repo = createRepository(storage);
const password = "Test-only-password-928!";
const enrollment = await ident.provision({
  email: "admin@example.test",
  username: "testadmin",
  name: "Test Admin",
  password,
  department: "operations",
  validUntil: "2099-01-01",
  admin: true,
});
const server = spawn(
  process.execPath,
  [
    path.join(root, "node_modules/next/dist/bin/next"),
    "dev",
    "--hostname",
    "127.0.0.1",
    "--port",
    "4184",
  ],
  {
    cwd: path.join(root, "apps/workspace"),
    env,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  },
);
let logs = "";
server.stdout.on("data", (d) => (logs += d));
server.stderr.on("data", (d) => (logs += d));
let browser;
try {
  let ready = false;
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(base + "/login")).ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  assert(ready, "isolated server ready: " + logs.slice(-1800));
  browser = await chromium.launch({
    headless: true,
    executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/login");
  await page.getByLabel("账号或邮箱", { exact: true }).fill("testadmin");
  await page.getByLabel("密码", { exact: true }).fill(password);
  assert.equal(await page.locator('input[name="code"]').count(), 0);
  await page.getByRole("button", { name: "登录工作区 →" }).click();
  await page.waitForURL(base + "/");
  const cookies = await context.cookies();
  const session = cookies.find((c) => c.name === "choir-session");
  assert(session?.httpOnly);
  assert.equal(session.sameSite, "Strict");
  await page.goto(base + "/admin/resources");
  await page.getByRole("heading", { name: "上传并归档一份资料" }).waitFor();
  const fields = {
    title: "HTTP test",
    summary: "Public fixture",
    year: "2026",
    version: "v1",
    category: "archive",
    department: "operations",
    previewMode: "pdf",
  };
  let r = await context.request.post(base + "/api/admin/uploads", {
    headers: { Origin: base },
    multipart: {
      ...fields,
      file: {
        name: "fake.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("fake"),
      },
    },
  });
  assert.equal(r.status(), 415);
  r = await context.request.post(base + "/api/admin/uploads", {
    headers: { Origin: base },
    multipart: {
      ...fields,
      file: {
        name: "test.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.7\nTest fixture"),
      },
    },
  });
  assert.equal(r.status(), 503);
  const index = await repo.list();
  assert.equal(index.length, 1);
  assert.equal(index[0].uploadState, "failed");
  assert.equal(index[0].status, "draft");
  assert.equal(
    (await (await context.request.get(base + "/api/resources")).json()).items
      .length,
    0,
  );
  await repo.reserve({
    id: "score-test",
    title: "Score",
    summary: "Fixture",
    year: "2026",
    version: "v1",
    category: "score",
    department: "all",
    previewMode: "none",
    storageKey: "scores/test.pdf",
    filename: "test.pdf",
    bytes: 100,
    updated: new Date().toISOString(),
  });
  await repo.publish("score-test", enrollment.id);
  await page.goto(base + "/library/score-test");
  await page.getByRole("button", { name: "下载原件 ↓" }).click();
  await page.getByRole("dialog").getByRole("heading", { name: "资料库尚未接通" }).waitFor();
  assert.equal(page.url(), base + "/library/score-test");
  await page.screenshot({ path: ".qa/screenshots/file-notice.png" });
  await page.getByRole("button", { name: "知道了" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.route("**/api/resources/score-test/download", route => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ code: "STORAGE_AUTH_FAILED", requestId: "775777be-0a62-463f-aada-83380c1950c8" }) }));
  await page.getByRole("button", { name: "下载原件 ↓" }).click();
  await page.getByRole("dialog").getByRole("heading", { name: "资料库连接需要更新" }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.unroute("**/api/resources/score-test/download");
  await repo.reserve({ id: "large-import-test", title: "Large private imported score", summary: "Test metadata only", category: "score", department: "private", allowedUsers: [enrollment.id], previewMode: "none", filename: "large.pdf", storageKey: "existing/曲库/large.pdf", bytes: 5 * 1024 * 1024, transferBlocked: true, year: "待整理", version: "原件", updated: new Date().toISOString() });
  await repo.publish("large-import-test", enrollment.id);
  assert.equal((await context.request.get(base + "/api/resources/large-import-test/download")).status(), 413);
  await page.goto(base + "/library/large-import-test");
  await page.getByText(/此文件超过当前网站的4MiB传输上限/).waitFor();
  assert.equal(await page.locator('a[href="/api/resources/large-import-test/download"]').count(), 0);
  await page.goto(base + "/admin/resources");
  await page.getByRole("heading", { name: "Large private imported score" }).waitFor();
  assert.equal(
    (
      await context.request.get(base + "/api/resources/score-test/preview")
    ).status(),
    403,
  );
  assert.equal(
    (
      await context.request.post(base + "/api/admin/storage", {
        headers: { Origin: "https://evil.test" },
      })
    ).status(),
    403,
  );
  await page.reload();
  await page.getByText(/上传失败或未确认/).waitFor();
  await page.screenshot({
    path: ".qa/screenshots/makers-file-index.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "退出登录 ↗" }).click();
  await page.waitForURL(base + "/login");
  assert.equal(
    (
      await context.request.get(base + "/api/resources", {
        headers: { Cookie: "choir-session=" + session.value },
      })
    ).status(),
    401,
  );
  const token = await ident.login(
    "admin@example.test",
    password,
  );
  await ident.revoke("admin@example.test");
  assert.equal(
    (
      await context.request.get(base + "/api/resources", {
        headers: { Cookie: "choir-session=" + token },
      })
    ).status(),
    403,
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS: password-only login with no verifier field, secure cookie, upload form, fake PDF rejected, cloud failure stays private, file index, score preview denied, CSRF, logout and officer revocation. No remote cloud writes.",
  );
} finally {
  await browser?.close();
  if (server.pid) {
    if (process.platform === "win32")
      spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
        timeout: 10000,
      });
    else server.kill("SIGTERM");
    server.stdout.destroy();
    server.stderr.destroy();
    server.unref();
  }
}
