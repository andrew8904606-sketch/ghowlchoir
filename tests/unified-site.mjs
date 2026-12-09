import { spawn, spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import path from "node:path";
import { chromium } from "@playwright/test";
import http from "node:http";
const root = process.cwd(), base = "http://127.0.0.1:4185";
const server = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", "4185"], {
  cwd: path.join(root, "apps/workspace"),
  env: { ...process.env, NODE_ENV: "production", LOCAL_REVIEW: "true", CHOIR_STORAGE: "makers",
    BETTER_AUTH_SECRET: "isolated-unified-test-not-production-1234567890",
    BETTER_AUTH_URL: "https://workspace.ghowlchoir.top", JIANGUOYUN_USER: "", JIANGUOYUN_APP_PASSWORD: "",
    MAKERS_PROJECT_ID: "", MAKERS_API_TOKEN: "" },
  windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
});
let logs = "", browser;
server.stdout.on("data", d => logs += d);
server.stderr.on("data", d => logs += d);
async function request(host, url = "/", extra = {}) {
  // Node fetch may replace Host; use HTTP directly to exercise virtual hosting.
  return new Promise((resolve, reject) => {
    const req = http.request(base + url, { method: extra.method || "GET", headers: { Host: host, ...extra.headers } }, res => {
      const chunks = [];
      res.on("data", d => chunks.push(d));
      res.on("end", () => resolve(new Response(Buffer.concat(chunks), {
        status: res.statusCode, headers: res.headers,
      })));
    });
    req.on("error", reject);
    req.setTimeout(5000, () => req.destroy(new Error("request timeout")));
    req.end();
  });
}
try {
  let ready = false;
  for (let i = 0; i < 50; i++) {
    try { if ((await request("www.ghowlchoir.top")).ok) { ready = true; break; } } catch {}
    await new Promise(r => setTimeout(r, 400));
  }
  assert(ready, logs);
  const home = await request("www.ghowlchoir.top");
  assert.equal(home.status, 200);
  assert.equal(home.headers.get("x-robots-tag"), null);
  assert.match(home.headers.get("content-security-policy"), /player\.bilibili\.com/);
  const html = await home.text();
  assert.match(html, /workspace\.ghowlchoir\.top/);
  assert.doesNotMatch(html, /http:\/\/127\.0\.0\.1/);
  const redirect = await request("ghowlchoir.top", "/about/?from=old");
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.get("location"), "https://www.ghowlchoir.top/about/?from=old");
  const privateRoot = await request("workspace.ghowlchoir.top");
  assert([303, 307, 308].includes(privateRoot.status));
  assert.match(privateRoot.headers.get("location"), /\/login$/);
  const login = await request("workspace.ghowlchoir.top", "/login");
  assert.equal(login.status, 200);
  assert.match(login.headers.get("cache-control"), /\bprivate, no-store\b/);
  assert.match(login.headers.get("x-robots-tag"), /noindex/);
  assert.match(login.headers.get("content-security-policy"), /frame-src 'self'/);
  assert.match(login.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.match(await login.text(), /<h1>团内工作区<\/h1>/);
  for (const url of ["/api/resources", "/api/resources/demo-score/download"]) {
    const response = await request("workspace.ghowlchoir.top", url);
    assert.equal(response.status, 401);
    assert.match(response.headers.get("cache-control"), /\bprivate, no-store\b/);
    assert.equal((await request("www.ghowlchoir.top", url)).status, 404);
  }
  for (const url of ["/.env.local", "/.generated/public-site.json", "/lib/store.mjs", "/login", "/unknown-page"])
    assert.equal((await request("www.ghowlchoir.top", url)).status, 404);
  assert.equal((await request("www.ghowlchoir.top", "/api/admin/uploads", { method: "POST" })).status, 405);
  assert.equal((await request("workspace.ghowlchoir.top", "/api/review", {
    method: "POST", headers: { Origin: "https://workspace.ghowlchoir.top" },
  })).status, 404); // Production must ignore LOCAL_REVIEW=true.
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe" });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("https://player.bilibili.com/**", r => r.fulfill({ contentType: "text/html", body: "Player placeholder" }));
  for (const url of ["/", "/about/", "/history/", "/performances/", "/performances/world-echo-2025/"]) {
    const response = await page.goto(base + url, { waitUntil: "networkidle" });
    assert.equal(response.status(), 200);
    assert.equal(await page.locator("h1").count(), 1);
    assert(await page.locator("body").evaluate(el => getComputedStyle(el).fontFamily !== '"Times New Roman"'));
    assert(await page.locator("img[src]").evaluateAll(images => images.every(i => !i.complete || i.naturalWidth > 0)));
  }
  assert.equal(await page.locator("iframe").count(), 0);
  await page.locator(".video-poster").click();
  await page.locator("iframe").waitFor();
  assert.equal(await page.locator("iframe").count(), 1);
  assert.deepEqual(errors, []);
  console.log("PASS: one production server serves both domains, root redirect, public assets and Bilibili page, private login and API authorization, no review mode, no private file exposure.");
} finally {
  await browser?.close();
  if (server.pid) {
    if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore", timeout: 10000 });
    else server.kill("SIGTERM");
    server.stdout.destroy(); server.stderr.destroy(); server.unref();
  }
}
