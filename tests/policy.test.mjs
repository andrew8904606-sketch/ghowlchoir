import test from "node:test";
import assert from "node:assert/strict";
import {
  officerAllowed,
  resourceAllowed,
  safeStorageKey,
  parseRange,
  reviewEnabled,
} from "../apps/workspace/lib/policy.mjs";
const officer = {
  id: "a",
  active: true,
  isOfficer: true,
  department: "operations",
  validUntil: "2099-01-01",
};
const resource = {
  status: "published",
  category: "archive",
  department: "operations",
  previewMode: "pdf",
  previewCurrent: true,
};
test("all file actions require current officer status", () => {
  for (const actor of [
    null,
    { ...officer, isOfficer: false },
    { ...officer, active: false },
    { ...officer, validUntil: "2020-01-01" },
    { ...officer, validUntil: "invalid" },
  ]) {
    assert.equal(officerAllowed(actor), false);
    for (const action of ["metadata", "download", "preview"])
      assert.equal(resourceAllowed(actor, resource, action), false);
  }
});
test("department and lifecycle restrictions apply before action", () => {
  assert.equal(resourceAllowed(officer, resource, "preview"), false);
  assert.equal(
    resourceAllowed(officer, { ...resource, department: "media" }, "download"),
    false,
  );
  assert.equal(
    resourceAllowed(officer, { ...resource, status: "withdrawn" }, "download"),
    false,
  );
});
test("scores never allow preview even if metadata is misconfigured", () => {
  assert.equal(
    resourceAllowed(officer, { ...resource, category: "score" }, "preview"),
    false,
  );
  assert.equal(
    resourceAllowed(officer, { ...resource, category: "score" }, "download"),
    true,
  );
  assert.equal(
    resourceAllowed(officer, { ...resource, previewCurrent: false }, "preview"),
    false,
  );
});
test("storage rejects traversal, arbitrary URLs and video directories", () => {
  for (const key of [
    "../x",
    "archives/../x",
    "/archives/a",
    "archives/%2e%2e/x",
    "archives\\a",
    "https://evil.test",
    "video-archive/a.mp4",
    "archives//a",
    "archives/\nabc",
  ])
    assert.throws(() => safeStorageKey(key));
  assert.equal(
    safeStorageKey("archives/2026/纪要.pdf"),
    "archives/2026/%E7%BA%AA%E8%A6%81.pdf",
  );
});
test("byte ranges are bounded and malformed ranges rejected", () => {
  assert.deepEqual(parseRange("bytes=0-9", 100), { start: 0, end: 9 });
  assert.deepEqual(parseRange("bytes=-10", 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange("bytes=95-", 100), { start: 95, end: 99 });
  for (const header of [
    "bytes=100-",
    "bytes=9-2",
    "bytes=0-1,5-6",
    "bytes=-0",
    "bytes=-",
    "anything",
  ])
    assert.throws(() => parseRange(header, 100));
});
test("local review is disabled in production and on non-loopback hosts", () => {
  assert.equal(
    reviewEnabled(
      { NODE_ENV: "development", LOCAL_REVIEW: "true" },
      "127.0.0.1:4174",
    ),
    true,
  );
  for (const host of ["example.org", "127.0.0.1.evil.test", "evil.test:4174"])
    assert.equal(
      reviewEnabled({ NODE_ENV: "development", LOCAL_REVIEW: "true" }, host),
      false,
    );
  assert.equal(
    reviewEnabled(
      { NODE_ENV: "production", LOCAL_REVIEW: "true" },
      "127.0.0.1:4174",
    ),
    false,
  );
});
