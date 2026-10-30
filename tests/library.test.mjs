import test from "node:test";
import assert from "node:assert/strict";
import { searchResources, effectiveKeywords, validFilename } from "../apps/workspace/lib/library-search.mjs";
import { createRepository } from "../apps/workspace/lib/repository.mjs";

test("filename first, keyword fallback, one hit per distinct comma-delimited term", () => {
  const resources = [
    { id: "a", filename: "音乐会 Never Enough 总谱.pdf", keywords: ["Never Enough", "音乐会"] },
    { id: "b", filename: "秋季策划.pdf", keywords: ["Never Enough", "音乐会"] },
    { id: "c", filename: "Never Enough.mid", keywords: [] },
    { id: "d", filename: "无关.pdf", keywords: ["Never", "Enough"] },
  ];
  const results = searchResources(resources, "Never Enough，音乐会,Never Enough");
  assert.deepEqual(results.map(r => r.resource.id), ["a", "b", "c"]);
  assert.equal(results[0].hits.length, 2);
  assert.equal(results[0].hits[0].source, "filename");
  assert.equal(results[1].hits[0].source, "keyword");
  assert.equal(searchResources(resources, "never enough").length, 0);
  assert.deepEqual(searchResources(resources, "").map(r => r.resource.id), ["a", "b", "c", "d"]);
});
test("manual edit/deletion wins over future automatic keywords", () => {
  const resource = { automaticKeywords: [{ id: "auto-a", value: "错误名称" }, { id: "auto-b", value: "错误地点" }] };
  const edits = [{ id: "auto-a", value: "正确名称" }, { id: "auto-b", value: null }, { id: "manual-c", value: "补充线索" }];
  assert.deepEqual(effectiveKeywords(resource, edits).map(w => w.value), ["正确名称", "补充线索"]);
});
test("independent keyword writes survive two repository instances and replacement", async () => {
  const data = new Map();
  const store = { get: async k => structuredClone(data.get(k) || null), put: async (k, v) => data.set(k, structuredClone(v)), list: async p => [...data.keys()].filter(k => k.startsWith(p + "/")), delete: async k => data.delete(k) };
  const one = createRepository(store), two = createRepository(store);
  await one.reserve({ id: "test", filename: "Never Enough.pdf", storageKey: "archives/old.pdf", updated: "2026-01-01", automaticKeywords: [] });
  await one.publish("test", "officer");
  assert.deepEqual((await two.get("test")).keywords, []);
  await Promise.all([one.editKeyword("test", { value: "音乐剧" }), two.editKeyword("test", { value: "Never Enough" })]);
  let row = await one.get("test");
  assert.deepEqual(new Set(row.keywords), new Set(["音乐剧", "Never Enough"]));
  const word = row.keywordItems[0];
  await two.editKeyword("test", { ...word, value: "更正" });
  await assert.rejects(one.editKeyword("test", { ...word, value: "过期" }), e => e.code === "KEYWORD_CHANGED");
  await one.replace("test", "archives/old.pdf", { storageKey: "archives/new.pdf", updated: "2026-02-01" });
  row = await two.get("test");
  assert(row.keywords.includes("更正"));
  const next = row.keywordItems.find(w => w.value === "更正");
  await one.editKeyword("test", { ...next, value: null });
  assert(!(await two.get("test")).keywords.includes("更正"));
  assert.equal((await two.get("test")).storageKey, "archives/new.pdf");
});
test("exact filename identity preserves Unicode and case while rejecting path characters", () => {
  assert(validFilename("Never Enough.pdf"));
  assert(validFilename("合唱团 音乐会.mscz"));
  for (const name of ["../x.pdf", "x/y.pdf", "x\\y.pdf", "bad\n.pdf", "", "  "]) assert(!validFilename(name));
});
test("a late missing-original result cannot erase a replacement index", async () => {
  const data = new Map();
  let onMissing;
  const store = { get: async k => structuredClone(data.get(k) || null), put: async (k, v) => {
    if (k.startsWith("missing/") && onMissing) { const run = onMissing; onMissing = null; await run(); }
    data.set(k, structuredClone(v));
  }, list: async p => [...data.keys()].filter(k => k.startsWith(p + "/")) };
  const repo = createRepository(store);
  await repo.reserve({ id: "race", storageKey: "archives/old.pdf", updated: "2026-01-01" });
  await repo.publish("race", "officer");
  onMissing = () => repo.replace("race", "archives/old.pdf", { storageKey: "archives/new.pdf" });
  await repo.forgetMissing("race", "archives/old.pdf");
  assert.equal((await repo.get("race")).storageKey, "archives/new.pdf");
  await assert.rejects(repo.forgetMissing("race", "archives/old.pdf"), e => e.code === "FILE_CHANGED");
  await repo.forgetMissing("race", "archives/new.pdf");
  assert.equal(await repo.get("race"), null);
});

test("manual summaries override late generation, survive refresh and reject stale edits",async()=>{
  const data=new Map(),store={get:async k=>structuredClone(data.get(k)||null),put:async(k,v)=>data.set(k,structuredClone(v)),list:async p=>[...data.keys()].filter(k=>k.startsWith(p+'/')),delete:async k=>data.delete(k)};
  const repo=createRepository(store),second=createRepository(store);
  await repo.reserve({id:'summary',filename:'file.pdf',storageKey:'archives/old.pdf',documentVersion:'v1',sha256:'hash',summary:'',updated:'2026-01-01'});await repo.publish('summary','actor');
  const before=await repo.get('summary');await repo.editSummary('summary',{summary:'人工修改\n保留换行',revision:before.summaryRevision});
  await store.put('document-results/v1',{resourceId:'summary',sourceSha256:'hash',summary:'迟到的模型结果',automaticKeywords:[],summarySource:'web-search',summaryReviewRequired:true});
  let row=await second.get('summary');assert.equal(row.summary,'人工修改\n保留换行');assert.equal(row.summaryReviewRequired,true);
  await assert.rejects(repo.editSummary('summary',{summary:'过期输入',revision:before.summaryRevision}),{code:'SUMMARY_CHANGED'});
  await assert.rejects(repo.editSummary('summary',{summary:'a'.repeat(24001),revision:row.summaryRevision}),{code:'INVALID_SUMMARY'});
  await repo.editSummary('summary',{summary:'',revision:row.summaryRevision});assert.equal((await repo.get('summary')).summary,'');
  row=await repo.get('summary');await repo.replace('summary','archives/old.pdf',{storageKey:'archives/new.pdf',documentVersion:'v2',summary:'新文件'});
  assert.equal((await second.get('summary')).summary,'新文件');
  await assert.rejects(repo.editSummary('summary',{summary:'旧版本修改',revision:row.summaryRevision}),{code:'SUMMARY_CHANGED'});
});
