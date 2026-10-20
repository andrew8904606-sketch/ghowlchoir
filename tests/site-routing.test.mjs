import test from "node:test";
import assert from "node:assert/strict";
import { siteForHost, publicPagePath } from "../apps/workspace/lib/site-routing.mjs";
test("only the exact workspace host routes to private app in production", () => {
  const env = { NODE_ENV: "production" };
  assert.equal(siteForHost("workspace.ghowlchoir.top", env), "workspace");
  assert.equal(siteForHost("WORKSPACE.GHOWLCHOIR.TOP:443", env), "workspace");
  for (const host of ["www.ghowlchoir.top", "preview.edgeone.dev", "workspace.ghowlchoir.top.evil.test", "127.0.0.1:4174", null])
    assert.equal(siteForHost(host, env), "public");
  assert.equal(siteForHost("ghowlchoir.top", env), "redirect");
  assert.equal(siteForHost("127.0.0.1:4174", { NODE_ENV: "development" }), "workspace");
});
test("public path mapping keeps nested concert routes and cannot map private files", () => {
  assert.equal(publicPagePath("/"), "/");
  assert.equal(publicPagePath("/about"), "/about/");
  assert.equal(publicPagePath("/performances/world-echo-2025/index.html"), "/performances/world-echo-2025/");
  assert.equal(publicPagePath("/.env.local"), "/.env.local");
});
