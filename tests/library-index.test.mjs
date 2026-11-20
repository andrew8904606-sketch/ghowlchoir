import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createStore } from "../apps/workspace/lib/store.mjs";
import { createRepository } from "../apps/workspace/lib/repository.mjs";
import { readLibraryIndex, libraryCard } from "../apps/workspace/lib/library-index.mjs";
import { resourceAllowed } from "../apps/workspace/lib/policy.mjs";
import { searchResources } from "../apps/workspace/lib/library-search.mjs";

test("the library reuses unchanged rows and invalidates search and visibility on writes", async t => {
  const dir = await mkdtemp(path.join(tmpdir(), "choir-library-index-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = createStore({
    CHOIR_STORAGE: "local",
    CHOIR_LOCAL_DATA: dir,
    BETTER_AUTH_SECRET: "isolated-library-index-test-secret-01234567890",
  });
  const reads = [];
  const read = store.get.bind(store);
  store.get = key => {
    reads.push(key);
    return read(key);
  };
  const repo = createRepository(store);
  for (const id of ["first", "second"]) {
    await store.put("resources/" + id, {
      id, filename: id + ".pdf", category: "archive", department: "all",
      updated: "2026-10-01T00:00:00.000Z", summary: "", documentVersion: id + "-v1",
      sha256: "test-hash", storageKey: "archives/" + id + ".pdf",
    });
    await store.put("ready/" + id, {});
  }
  const load = () => readLibraryIndex(store, repo);
  assert.equal((await load()).length, 2);
  reads.length = 0;
  assert.equal((await load()).length, 2);
  assert.ok(reads.length > 0 && reads.every(key => key.startsWith("library-index-v1/")));

  await store.put("document-results/second-v1", {
    summary: "已生成摘要", resourceId: "second", sourceSha256: "test-hash",
    automaticKeywords: [{ id: "topic", value: "乐谱" }],
  });
  reads.length = 0;
  const edited = await load();
  assert.deepEqual(searchResources(edited, "乐谱").map(row => row.resource.id), ["second"]);
  assert.equal(edited.find(row => row.id === "second").summary, "已生成摘要");
  assert.ok(reads.includes("resources/second"));
  assert.ok(!reads.includes("resources/first"));

  await store.put("keyword-edits/second/topic", { id: "topic", value: "合唱" });
  assert.equal(searchResources(await load(), "乐谱").length, 0);
  assert.equal(searchResources(await load(), "合唱").length, 1);
  const second = await store.get("resources/second");
  await store.put("resources/second", { ...second, department: "private", allowedUsers: ["another"] });
  const actor = { id: "officer", active: true, isOfficer: true, department: "operations", validUntil: "2099-01-01" };
  assert.deepEqual((await load()).filter(row => resourceAllowed(actor, row, "metadata")).map(row => row.id), ["first"]);
  assert.ok(!Object.hasOwn(libraryCard((await load()).find(row => row.id === "second")), "allowedUsers"));
  await repo.forgetMissing("second", second.storageKey);
  assert.deepEqual((await load()).map(row => row.id), ["first"]);
  await repo.withdraw("first", actor.id);
  assert.deepEqual(await load(), []);
});

test("a file header and summary skip unrelated detail records", async () => {
  const reads = [];
  const repo = createRepository({
    async get(key) {
      reads.push(key);
      if (key === "resources/file") return { id: "file", filename: "file.pdf", documentVersion: "version", summary: "Summary" };
      return key === "ready/file" ? {} : null;
    },
    async list() {
      assert.fail("header and summary must not list keywords");
    },
  });
  assert.equal((await repo.get("file", "header")).filename, "file.pdf");
  assert.deepEqual(reads, ["resources/file", "withdrawals/file", "ready/file"]);
  reads.length = 0;
  assert.equal((await repo.get("file", "summary")).summary, "Summary");
  assert.deepEqual(reads, [
    "resources/file", "withdrawals/file", "ready/file", "document-results/version", "summary-edits/file",
  ]);
});
