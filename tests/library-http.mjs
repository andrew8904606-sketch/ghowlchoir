import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile, unlink, rename } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { createStore } from "../apps/workspace/lib/store.mjs";
import { createIdentity } from "../apps/workspace/lib/identity.mjs";
import { createRepository } from "../apps/workspace/lib/repository.mjs";
import { createCosFixture } from "./helpers/cos-fixture.mjs";
const root = process.cwd(), base = "http://127.0.0.1:4184";
await mkdir(".qa/screenshots", { recursive: true });
const fixture = await mkdtemp(path.join(root, ".qa/library-http-"));
const env = { ...process.env, NODE_ENV: "development", CHOIR_TEST_BUILD: "1", NEXT_TELEMETRY_DISABLED: "1",
  CHOIR_STORAGE: "local", CHOIR_LOCAL_DATA: path.join(fixture, "index"), LOCAL_REVIEW: "false",
  BETTER_AUTH_URL: base, BETTER_AUTH_SECRET: "local-integration-only-secret-01234567890123456789",
  COS_BUCKET: "choir-fixture-1250000000", COS_REGION: "ap-guangzhou", COS_SECRET_ID: "fixture-id", COS_SECRET_KEY: "fixture-secret",
  CHOIR_COS_FIXTURE: path.join(fixture, "cos"), MAKERS_PROJECT_ID: "", MAKERS_API_TOKEN: "",
  NODE_OPTIONS: `--import=${pathToFileURL(path.join(root, "tests/helpers/cos-fixture.mjs"))}` };
await mkdir(env.CHOIR_COS_FIXTURE, { recursive: true });
const cosFetch = createCosFixture(env.CHOIR_COS_FIXTURE);
const store = createStore(env), repo = createRepository(store), identity = createIdentity(store);
const enrollment = await identity.provision({ email: "test@example.test", username: "librarytest", name: "资料测试团干", password: "Test-password-928!", department: "operations", validUntil: "2099-01-01", admin: true });
const server = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "dev", "--hostname", "127.0.0.1", "--port", "4184"], { cwd: path.join(root, "apps/workspace"), env, stdio: ["ignore", "pipe", "pipe"] });
let logs = "", browser;
server.stdout.on("data", chunk => logs += chunk); server.stderr.on("data", chunk => logs += chunk);
try {
  let ready = false;
  for (let i = 0; i < 80; i++) { try { if ((await fetch(base + "/login")).ok) { ready = true; break; } } catch {} await new Promise(r => setTimeout(r, 500)); }
  assert(ready, logs.slice(-3000));
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : process.platform === "win32" ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : undefined) });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  await context.route("https://choir-fixture-1250000000.cos.ap-guangzhou.myqcloud.com/**", async route => {
    const request = route.request();
    const response = await cosFetch(request.url(), { method: request.method(), headers: request.headers(), body: request.postDataBuffer() || undefined });
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
  });
  async function authorizeAndSend(filename, bytes) {
    const start = await context.request.post(base + "/api/admin/uploads", { headers: { Origin: base }, data: { filename, bytes: bytes.length } });
    assert.equal(start.status(), 200);
    const ticket = await start.json();
    const put = await cosFetch(ticket.url, { method: "PUT", headers: ticket.headers, body: bytes });
    assert.equal(put.status, 200);
    return ticket;
  }
  const page = await context.newPage(), errors = [], uploadBodies = [];
  page.on("request", request => { if (request.url().includes("/api/admin/uploads") && request.method() === "POST") uploadBodies.push(request.postDataBuffer()?.length || 0); });
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(base + "/login");
  await page.getByLabel("账号或邮箱", { exact: true }).fill("librarytest"); await page.getByLabel("密码", { exact: true }).fill("Test-password-928!");
  await page.getByRole("button", { name: "登录工作区 →" }).click(); await page.waitForURL(base + "/");
  await page.goto(base + "/admin/resources");
  const payload = Buffer.alloc(8 * 1024 * 1024, 65); payload.set(Buffer.from("%PDF-1.7\n"));
  await page.getByLabel("选择文件", { exact: true }).setInputFiles({ name: "Never Enough.pdf", mimeType: "application/pdf", buffer: payload });
  assert.equal(await page.getByLabel("文件名称", { exact: true }).inputValue(), "Never Enough");
  await page.getByRole("button", { name: "上传", exact: true }).click();
  await page.getByText("上传完成", { exact: true }).waitFor({ timeout: 30000 });
  let index = await repo.list(), row = index.find(r => r.status === "published");
  assert(row); assert.deepEqual(row.keywords, []); assert.equal(row.bytes, payload.length);
  await page.getByRole("link", { name: "查看这份资料" }).click();
  await page.getByRole("button", { name: "新增检索关键词" }).click();
  await page.getByLabel("关键词", { exact: true }).fill("音乐剧"); await page.getByRole("button", { name: "确定", exact: true }).click();
  await page.getByRole("button", { name: "修改关键词 音乐剧", exact: true }).waitFor();
  await page.getByRole("button", { name: "修改关键词 音乐剧", exact: true }).click(); await page.getByLabel("关键词", { exact: true }).fill("音乐剧改编");
  await page.getByRole("button", { name: "确定", exact: true }).click(); await page.getByRole("button", { name: "修改关键词 音乐剧改编", exact: true }).waitFor();
  await page.getByRole("button", { name: "新增检索关键词" }).click(); await page.getByLabel("关键词", { exact: true }).fill("Never Enough"); await page.getByRole("button", { name: "确定", exact: true }).click(); await page.getByRole("button", { name: "修改关键词 Never Enough", exact: true }).waitFor();
  await page.getByLabel("搜索资料", { exact: true }).fill("Never Enough,Never Enough，音乐剧");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  assert.equal(await page.locator(".library-row").count(), 1); assert.match(await page.locator(".file-hits").innerText(), /命中 2 个线索/);
  const downloadEvent = page.waitForEvent("download"); await page.getByRole("button", { name: "下载 ↓", exact: true }).click();
  const download = await downloadEvent; assert.equal(download.suggestedFilename(), "Never Enough.pdf");
  assert.deepEqual(await readFile(await download.path()), payload);
  await page.screenshot({ path: ".qa/screenshots/library-desktop.png", fullPage: true });
  await page.reload(); await page.getByRole("button", { name: "删除关键词 音乐剧改编", exact: true }).waitFor();
  await page.getByRole("button", { name: "删除关键词 音乐剧改编", exact: true }).click(); await page.getByRole("button", { name: "修改关键词 音乐剧改编", exact: true }).waitFor({ state: "detached" });
  assert.deepEqual((await createRepository(createStore(env)).get(row.id)).keywords, ["Never Enough"]);
  // Conflict detection happens before the upstream PUT, and overwrite preserves manual keywords.
  await store.put("resources/" + row.id, { ...await store.get("resources/" + row.id), department: "private", allowedUsers: [enrollment.id] });
  await page.goto(base + "/admin/resources");
  const replacement = Buffer.from("%PDF-1.7\nReplacement");
  await page.getByLabel("选择文件", { exact: true }).setInputFiles({ name: "Never Enough.pdf", mimeType: "application/pdf", buffer: replacement });
  await page.getByRole("button", { name: "上传", exact: true }).click(); await page.getByRole("button", { name: "覆盖原文件", exact: true }).waitFor();
  assert.equal((await readFile(path.join(env.CHOIR_COS_FIXTURE, "requests.jsonl"), "utf8")).split("\n").filter(s => s.includes('"PUT"') && s.includes('archives/incoming/')).length, 1);
  await page.getByRole("button", { name: "覆盖原文件", exact: true }).click(); await page.getByText("上传完成", { exact: true }).waitFor();
  const overwritten = await repo.get(row.id); assert.deepEqual(overwritten.keywords, ["Never Enough"]); assert.notEqual(overwritten.storageKey, row.storageKey);
  assert.equal(overwritten.department, "private"); assert.deepEqual(overwritten.allowedUsers, [enrollment.id]);
  await identity.provision({ email: "other@example.test", username: "libraryother", name: "Other", password: "Other-password-928!", department: "media", validUntil: "2099-01-01" });
  const otherToken = await identity.login("libraryother", "Other-password-928!");
  const otherHeaders = { Cookie: `choir-session=${otherToken}`, Origin: base };
  assert.equal((await context.request.get(base + `/api/resources/${row.id}/download`, { headers: otherHeaders })).status(), 404);
  assert.equal((await context.request.patch(base + `/api/resources/${row.id}/keywords`, { headers: otherHeaders, data: { value: "blocked" } })).status(), 404);
  // Published originals never receive browser PUT grants, so old copies can be removed immediately.
  await assert.rejects(readFile(path.join(env.CHOIR_COS_FIXTURE, row.storageKey)), {code:'ENOENT'});
  // The application API receives JSON only, never an original body.
  assert(uploadBodies.length >= 4); assert(uploadBodies.every(bytes => bytes < 16384));
  const rawBody = await context.request.post(base + "/api/admin/uploads", { headers: { Origin: base, "Content-Type": "application/octet-stream" }, data: Buffer.from("file") });
  assert.equal(rawBody.status(), 400);
  // Publication failure retains the pending operation and original until its grant expires.
  const indexTicket = await authorizeAndSend("索引失败.mid", Buffer.from("midi"));
  const auditDirectory = path.join(env.CHOIR_LOCAL_DATA, "audit");
  await rename(auditDirectory, auditDirectory + "-preserved"); await writeFile(auditDirectory, "controlled index write failure");
  try {
    const indexFailure = await context.request.post(base + "/api/admin/uploads", { headers: { Origin: base }, data: { uploadId: indexTicket.uploadId } });
    assert.equal(indexFailure.status(), 503);
    const pending = await store.get("operations/" + indexTicket.uploadId);
    assert.equal(pending.phase, "result-unconfirmed"); assert(await readFile(path.join(env.CHOIR_COS_FIXTURE, pending.storageKey)));
    assert.equal((await repo.get(pending.resourceId)).status, "draft");
  } finally { await unlink(auditDirectory); await rename(auditDirectory + "-preserved", auditDirectory); }
  await page.goto(base + "/library");
  await writeFile(path.join(env.CHOIR_COS_FIXTURE, "download-error"), "429");
  await page.getByRole("button", { name: "下载 ↓", exact: true }).click();
  await page.getByRole("dialog").getByRole("heading", { name: "原件存储访问频繁" }).waitFor(); await page.getByRole("button", { name: "知道了" }).click();
  await unlink(path.join(env.CHOIR_COS_FIXTURE, "download-error"));
  assert.equal((await repo.get(row.id)).status, "published");
  // Deletion confirmation, upstream failure recovery, CSRF and final source removal.
  const deleteTicket=await authorizeAndSend('删除测试.pdf',Buffer.from('%PDF-1.7\nDelete fixture'));
  const completed=await context.request.post(base+'/api/admin/uploads',{headers:{Origin:base},data:{uploadId:deleteTicket.uploadId}});
  assert.equal(completed.status(),201);const deletedId=(await completed.json()).id,deleteRow=await repo.get(deletedId);
  assert.equal((await context.request.delete(base+'/api/admin/resources',{headers:{Origin:'https://evil.test'},data:{id:deletedId,revision:deleteRow.updated}})).status(),403);
  assert.equal((await context.request.delete(base+'/api/admin/resources',{headers:otherHeaders,data:{id:row.id,revision:overwritten.updated}})).status(),404);
  await page.goto(base+'/library');
  await page.getByRole('button',{name:'删除文件 删除测试.pdf',exact:true}).click();
  await page.screenshot({path:'.qa/screenshots/file-delete-confirmation.png'});
  await page.getByRole('dialog').getByRole('button',{name:'取消',exact:true}).click();
  assert(await repo.get(deletedId));
  await writeFile(path.join(env.CHOIR_COS_FIXTURE,'delete-error'),'403');
  await page.getByRole('button',{name:'删除文件 删除测试.pdf',exact:true}).click();await page.getByRole('button',{name:'确认删除',exact:true}).click();
  await page.getByRole('dialog').getByRole('heading',{name:'原件存储未允许访问',exact:true}).waitFor();
  assert.equal((await repo.get(deletedId)).status,'published');assert(await readFile(path.join(env.CHOIR_COS_FIXTURE,deleteRow.storageKey)));
  await page.getByRole('button',{name:'知道了',exact:true}).click();await unlink(path.join(env.CHOIR_COS_FIXTURE,'delete-error'));
  await page.getByRole('button',{name:'删除文件 删除测试.pdf',exact:true}).click();await page.getByRole('button',{name:'确认删除',exact:true}).click();
  await page.getByRole('button',{name:'删除文件 删除测试.pdf',exact:true}).waitFor({state:'detached'});
  assert.equal(await repo.get(deletedId),null);await assert.rejects(readFile(path.join(env.CHOIR_COS_FIXTURE,deleteRow.storageKey)),{code:'ENOENT'});
  assert.equal((await context.request.get(base+`/api/resources/${deletedId}/download?authorize=1`)).status(),404);
  const noRepublish=await context.request.post(base+'/api/admin/uploads',{headers:{Origin:base},data:{uploadId:deleteTicket.uploadId}});
  assert.equal(noRepublish.status(),409);assert.equal(await repo.get(deletedId),null);
  const replay=await cosFetch(deleteTicket.url,{method:'PUT',headers:deleteTicket.headers,body:Buffer.from('%PDF-1.7\nDelete fixture')});
  assert.equal(replay.status,200); // A still-valid grant can recreate only its incoming object.
  await assert.rejects(readFile(path.join(env.CHOIR_COS_FIXTURE,deleteRow.storageKey)),{code:'ENOENT'});
  const changedTarget=new URL(deleteTicket.url);changedTarget.pathname='/'+deleteRow.storageKey;
  assert.equal((await cosFetch(changedTarget.toString(),{method:'PUT',headers:deleteTicket.headers,body:Buffer.from('blocked')})).status,403);
  await unlink(path.join(env.CHOIR_COS_FIXTURE,new URL(deleteTicket.url).pathname.slice(1)));
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `overflow ${width}`);
  }
  await page.setViewportSize({ width: 390, height: 844 }); await page.getByRole("button", { name: "Never Enough.pdf", exact:true }).click();
  await page.screenshot({ path: ".qa/screenshots/library-mobile.png", fullPage: true });
  const csrf = await context.request.patch(base + `/api/resources/${row.id}/keywords`, { headers: { Origin: "https://evil.test" }, data: { value: "blocked" } }); assert.equal(csrf.status(), 403);
  assert.equal((await context.request.get(base + `/api/resources/${row.id}/preview`)).status(), 403);
  // Root misconfiguration and HEAD probes must never delete a valid index.
  await writeFile(path.join(env.CHOIR_COS_FIXTURE, "download-error"), "404");
  await writeFile(path.join(env.CHOIR_COS_FIXTURE, "root-error"), "404");
  const rootMissing = await context.request.get(base + `/api/resources/${row.id}/download`);
  assert.equal((await rootMissing.json()).code, "COS_BUCKET_NOT_FOUND");
  assert.equal((await repo.get(row.id)).status, "published");
  assert.equal((await context.request.head(base + `/api/resources/${row.id}/download`)).status(), 404);
  assert.equal((await repo.get(row.id)).status, "published");
  await unlink(path.join(env.CHOIR_COS_FIXTURE, "download-error")); await unlink(path.join(env.CHOIR_COS_FIXTURE, "root-error"));
  await unlink(path.join(env.CHOIR_COS_FIXTURE, overwritten.storageKey));
  await page.getByRole("button", { name: "下载 ↓", exact: true }).click(); await page.getByRole("dialog").getByRole("heading", { name: "原文件不存在", exact: true }).waitFor();
  assert.equal(await repo.get(row.id), null);
  await page.getByRole("button", { name: "知道了", exact: true }).click();
  const session = (await context.cookies()).find(c => c.name === "choir-session");
  await page.getByRole("button", { name: "退出登录 ↗" }).click(); await page.waitForURL(base + "/login");
  assert.equal((await context.request.get(base + "/api/resources", { headers: { Cookie: `choir-session=${session.value}` } })).status(), 401);
  const token = await identity.login("librarytest", "Test-password-928!"); await identity.revoke("test@example.test");
  assert.equal((await context.request.get(base + "/api/resources", { headers: { Cookie: `choir-session=${token}` } })).status(), 403);
  assert.deepEqual(errors, []);
  console.log("PASS: local HTTP + browser COS direct upload (8 MiB), server-side promotion, JSON-only Makers requests, signed native attachment redirect and byte equality, empty keywords, keyword add/edit/delete, search, conflict before PUT, overwrite/manual-scope preservation, deletion confirmation/cancel, deletion error preserves original/index, confirmed deletion removes original/index, deleted uploads cannot republish, pending commit safety, upstream error popup, responsive layout, CSRF, preview denied, missing-original cleanup, logout/revocation. COS and persistence are isolated fixtures; no real cloud writes.");
} catch (error) { console.error(logs.slice(-5000)); throw error; }
finally { await browser?.close(); server.kill("SIGTERM"); server.stdout.destroy(); server.stderr.destroy(); server.unref(); }
