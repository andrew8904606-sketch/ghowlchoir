import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { request as httpRequest } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = path.join(root, "apps/workspace");
const built = JSON.parse(await readFile(path.join(app, ".next/required-server-files.json"), "utf8"));
const expected = built.config.env.CHOIR_WORKSPACE_CSP;
assert(!expected.includes("'unsafe-eval'"), "Production CSP must disallow dynamic JavaScript evaluation.");
const connect = /(?:^|; )connect-src ([^;]+)/.exec(expected)?.[1];
assert.match(connect || "", /^'self' https:\/\/[a-z0-9-]+\.cos\.[a-z0-9-]+\.myqcloud\.com$/,
  "Build with COS_BUCKET and COS_REGION before running the production CSP regression.");
const port = 4185;
function request(pathname, host) {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ hostname: "127.0.0.1", port, path: pathname, headers: { Host: host } }, response => {
      const headers = new Headers();
      for (const [key, value] of Object.entries(response.headers))
        if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
      response.resume();
      response.on("end", () => resolve(new Response(null, { status: response.statusCode, headers })));
      response.on("error", reject);
    });
    req.setTimeout(2000, () => req.destroy(new Error("Production HTTP probe timed out.")));
    req.on("error", reject); req.end();
  });
}
// Simulate an Edge runtime that receives none of the Node function's COS settings.
const server = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port)], {
  cwd: app, stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", COS_BUCKET: "", COS_REGION: "",
    COS_SECRET_ID: "", COS_SECRET_KEY: "", CHOIR_WORKSPACE_CSP: "" },
});
let logs = "";
const statuses = new Set();
server.stdout.on("data", chunk => { logs = (logs + chunk).slice(-3000); });
server.stderr.on("data", chunk => { logs = (logs + chunk).slice(-3000); });
try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw new Error("Production test server exited before readiness.");
    try { const response = await request("/login", "workspace.ghowlchoir.top");
      statuses.add(response.status);
      await response.body?.cancel(); if (response.ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  assert(ready, `Production test server did not become ready. HTTP statuses: ${[...statuses]}. ${logs}`);
  for (const pathname of ["/login", "/admin/resources"]) {
    const response = await request(pathname, "workspace.ghowlchoir.top");
    assert.equal(response.headers.get("content-security-policy"), expected,
      "Compiled middleware must keep its exact COS allowlist without runtime environment variables.");
    assert(!expected.includes("https:;") && !expected.includes("connect-src *"));
    await response.body?.cancel();
  }
  const publicResponse = await request("/", "www.ghowlchoir.top");
  assert.equal(publicResponse.status, 200);
  assert(!publicResponse.headers.get("content-security-policy").includes("myqcloud.com"));
  await publicResponse.body?.cancel();
  console.log("PASS: production middleware retains exact COS connect/frame allowlist without runtime COS settings; public-site policy stays separate.");
} finally {
  server.kill("SIGTERM"); server.stdout.destroy(); server.stderr.destroy(); server.unref();
}
