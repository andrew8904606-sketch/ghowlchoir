import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createDav } from "../apps/workspace/lib/webdav.mjs";
import { resourceAllowed, safeStorageKey } from "../apps/workspace/lib/policy.mjs";
const actor = { id: "admin", active: true, isOfficer: true, admin: true, mode: "live", department: "operations", validUntil: "2099-01-01" };
const env = { JIANGUOYUN_ROOT: "专用资料", JIANGUOYUN_USER: "test", JIANGUOYUN_APP_PASSWORD: "test-password" };
test("existing paths stay under the root and can be read but never uploaded over", async () => {
  const calls = [];
  const dav = createDav(env, async (url, options) => { calls.push({ url, method: options.method }); return new Response("sample"); });
  await dav.read(actor, "existing/曲库/歌曲.pdf");
  assert(calls[0].url.endsWith(encodeURIComponent("专用资料") + "/" + encodeURIComponent("曲库") + "/" + encodeURIComponent("歌曲.pdf")));
  await assert.rejects(dav.upload(actor, "existing/曲库/歌曲.pdf", Buffer.from("a")));
  for (const path of ["existing", "existing/../private.pdf", "existing/a%2fb", "existing//a", "existing/https://evil.test"]) assert.throws(() => safeStorageKey(path));
  assert.equal(calls.length, 1);
});
test("metadata scan is admin-only and sends PROPFIND Depth 1 without GET", async () => {
  const calls = [];
  const dav = createDav(env, async (url, options) => { calls.push(options); return new Response('<d:multistatus xmlns:d="DAV:"/>', { status: 207 }); });
  await assert.rejects(dav.listMetadata({ ...actor, admin: false }));
  await assert.rejects(dav.listMetadata({ ...actor, mode: "review" }));
  await dav.listMetadata(actor);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "PROPFIND");
  assert.equal(calls[0].headers.Depth, "1");
});
test("imported private scores are visible only to the designated account and never previewable", () => {
  const row = { category: "score", status: "published", department: "private", allowedUsers: ["admin"], previewMode: "none" };
  assert(resourceAllowed(actor, row, "download"));
  assert(!resourceAllowed({ ...actor, id: "other" }, row, "metadata"));
  assert(!resourceAllowed(actor, row, "preview"));
});
test("DAV parser reads only successful properties and rejects entity declarations", () => {
  const parse = input => spawnSync("python", ["apps/workspace/scripts/parse-dav.py"], { input, encoding: "utf8", windowsHide: true });
  const r = parse('<d:multistatus xmlns:d="DAV:"><d:response><d:href>/dav/root/a.pdf</d:href><d:propstat><d:prop><d:getcontentlength>42</d:getcontentlength><d:resourcetype/></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>');
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout)[0].bytes, 42);
  assert.notEqual(parse('<!DOCTYPE root [<!ENTITY x "bad">]><root/>').status, 0);
});
