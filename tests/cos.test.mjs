import test from "node:test";
import assert from "node:assert/strict";
import { createCos } from "../apps/workspace/lib/cos.mjs";
import { cosOrigin } from "../apps/workspace/lib/cos-public.mjs";
import { workspacePolicy } from "../apps/workspace/lib/site-routing.mjs";
const env = { COS_BUCKET: "choir-test-1250000000", COS_REGION: "ap-guangzhou", COS_SECRET_ID: "permanent-id", COS_SECRET_KEY: "permanent-secret" };
const actor = { id: "officer", active: true, isOfficer: true, validUntil: "2099-01-01", mode: "live" };
const key = "archives/incoming/00000000-0000-0000-0000-000000000000.pdf";
const resource = { storageProvider: "cos", storageBucket: env.COS_BUCKET, storageRegion: env.COS_REGION, storageKey: "archives/00000000-0000-0000-0000-000000000000.pdf", filename: "曲谱 #1.pdf" };
function fixture({ versioning = "<VersioningConfiguration></VersioningConfiguration>", acl = "<AccessControlPolicy><Owner>private</Owner></AccessControlPolicy>", status = 200, copyResult = '<CopyObjectResult><ETag>"fixture-etag"</ETag></CopyObjectResult>' } = {}) {
  const calls = [], policies = [];
  const cos = createCos(env, {
    fetcher: async (input, options) => {
      const url = new URL(input); calls.push({ url, method: options.method });
      assert.equal(url.origin, cosOrigin(env)); assert.equal(options.redirect, "error");
      if (url.searchParams.has("versioning")) return new Response(versioning);
      if (url.searchParams.has("acl")) return new Response(acl);
      if (options.method === "PUT" && options.headers?.["x-cos-copy-source"]) return new Response(copyResult);
      return new Response(null, { status, headers: { "content-length": "9000000", etag: '"fixture-etag"' } });
    },
    grant: async options => { policies.push(options.policy); return { expiredTime: Math.floor(Date.now() / 1000) + 1800,
      credentials: { tmpSecretId: "temporary-id", tmpSecretKey: "temporary-secret", sessionToken: "temporary-token" } }; },
  });
  return { cos, calls, policies };
}
test("COS PUT ticket is private, write-once, exact-key scoped and size restricted", async () => {
  const { cos, policies } = fixture();
  const ticket = await cos.authorizeUpload(actor, key, 9000000, Date.now() + 1800000);
  const url = new URL(ticket.url), statement = policies[0].statement[0];
  assert.deepEqual(statement.action, ["name/cos:PutObject"]);
  assert(statement.resource[0].endsWith("/" + key)); assert(!statement.resource[0].includes("*"));
  assert.equal(statement.condition.numeric_less_than_equal["cos:content-length"], 9000000);
  assert.match(url.searchParams.get("q-header-list"), /x-cos-forbid-overwrite/);
  assert.equal(url.searchParams.get("q-ak"), "temporary-id");
  assert.equal(url.searchParams.get("x-cos-security-token"), "temporary-token");
  assert.equal(ticket.headers["x-cos-forbid-overwrite"], "true");
  await assert.rejects(cos.authorizeUpload(actor,resource.storageKey,4,Date.now()+1800000),{code:"INVALID_STORAGE_KEY"});
  assert(!JSON.stringify(ticket).includes("permanent-id")); assert(!JSON.stringify(ticket).includes("secret"));
});
test("COS refuses public or versioned buckets and never issues a grant", async () => {
  for (const input of [{ versioning: "<VersioningConfiguration><Status>Enabled</Status></VersioningConfiguration>" },
    { versioning: "<VersioningConfiguration><Status>Suspended</Status></VersioningConfiguration>" },
    { acl: "<AccessControlPolicy><URI>http://cam.qcloud.com/groups/global/AllUsers</URI></AccessControlPolicy>" },
    { acl: "not a valid bucket response" }]) {
    const { cos, policies } = fixture(input);
    await assert.rejects(cos.authorizeUpload(actor, key, 4, Date.now() + 1800000), { code: "COS_CONFIG_UNSAFE" });
    assert.equal(policies.length, 0);
  }
});
test("COS object checks reject wrong location and account scope before network", async () => {
  const { cos, calls } = fixture();
  await assert.rejects(cos.head(actor, { ...resource, storageBucket: "other-1250000000" }), { code: "COS_LOCATION_MISMATCH" });
  await assert.rejects(cos.head({ ...actor, mode: "review" }, resource), { code: "OFFICER_REQUIRED" });
  await assert.rejects(cos.head(actor, { ...resource, storageKey: "archives/../secret" }));
  assert.equal(calls.length, 0);
  assert.equal(cosOrigin({ ...env, COS_REGION: "ap-guangzhou.evil.test" }), "");
});
test("COS downloads are signed attachments; signing never reads the original", async () => {
  const { cos, calls } = fixture();
  const url = new URL(await cos.downloadUrl(actor, resource));
  assert.equal(calls.length, 0);
  assert.match(url.searchParams.get("response-content-disposition"), /^attachment;/);
  assert(url.searchParams.get("response-content-disposition").includes(encodeURIComponent(resource.filename)));
  assert.match(url.searchParams.get("q-url-param-list"), /response-content-disposition/);
  assert.equal(url.searchParams.get("response-content-type"), "application/octet-stream");
  assert.deepEqual(await cos.head(actor, resource), { bytes: 9000000, etag: '"fixture-etag"' });
  assert.deepEqual(calls.map(c => c.method), ["HEAD"]);
});
test("COS failures are classified without leaking URLs or upstream bodies", async () => {
  for (const [status, code] of [[404,"SOURCE_NOT_FOUND"],[403,"COS_AUTH_FAILED"],[429,"COS_RATE_LIMIT"],[504,"COS_TIMEOUT"]]) {
    const { cos } = fixture({ status }); await assert.rejects(cos.head(actor, resource), { code });
  }
});
test("workspace CSP grants only the configured COS origin", () => {
  const policy = workspacePolicy(env);
  assert(policy.includes(`connect-src 'self' ${cosOrigin(env)}`)); assert(policy.includes(`frame-src 'self' ${cosOrigin(env)}`));
  assert(!policy.includes("connect-src *")); assert(!policy.includes("permanent-secret"));
  assert(workspacePolicy({}).includes("connect-src 'self';"));
});
test("COS promotes incoming objects internally, binds source revision and rejects embedded copy errors", async () => {
  const source={...resource,storageKey:key};
  const {cos,calls}=fixture();
  assert.deepEqual(await cos.promote(actor,source,resource,'"fixture-etag"'),{bytes:9000000,etag:'"fixture-etag"'});
  assert.deepEqual(calls.map(c=>c.method),['PUT','HEAD']);
  assert.match(calls[0].url.searchParams.get('q-header-list'),/x-cos-copy-source-if-match/);
  await assert.rejects(cos.promote(actor,resource,source,'"fixture-etag"'),{code:'INVALID_STORAGE_KEY'});
  const failed=fixture({copyResult:'<Error><Code>InternalError</Code></Error>'});
  await assert.rejects(failed.cos.promote(actor,source,resource,'"fixture-etag"'),{code:'COS_UNAVAILABLE'});
  assert.equal(failed.calls.length,1);
});
