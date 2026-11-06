import test from "node:test";
import assert from "node:assert/strict";
import { createDirectUploads } from "../apps/workspace/lib/direct-uploads.mjs";
import { createRepository } from "../apps/workspace/lib/repository.mjs";
const actor = { id: "officer", department: "operations", active: true, isOfficer: true, validUntil: "2099-01-01", mode: "live" };
function fixture() {
  const values = new Map(), objects = new Map(), deleted = [], grants = [];
  const s = { get: async k => values.has(k) ? structuredClone(values.get(k)) : null,
    put: async (k,v) => { values.set(k, structuredClone(v)); }, delete: async k => { values.delete(k); },
    list: async p => [...values.keys()].filter(k => k.startsWith(p + "/")) };
  const repo = createRepository(s), cos = {
    settings: () => ({ Bucket: "fixture-1250000000", Region: "ap-guangzhou" }), uploadTtl: () => 1800,
    assertLocation: () => {}, authorizeUpload: async (a,key,bytes) => { grants.push(key); return { url: "https://fixture/upload", headers: {}, bytes }; },
    head: async (a,row) => { if (!objects.has(row.storageKey)) throw Object.assign(new Error(), { code: "SOURCE_NOT_FOUND" }); return objects.get(row.storageKey); },
    promote: async(a,source,target) => { const original=objects.get(source.storageKey);objects.set(target.storageKey,original);return original; },
    remove: async(a,row) => { objects.delete(row.storageKey); },
  };
  const options = { store:s,repo,cos,reauthorize:async()=>actor,removePrevious:async(a,row)=>{deleted.push(row.storageKey);objects.delete(row.storageKey);} };
  const uploads = createDirectUploads(options);
  async function receive(ticket,bytes=8*1024*1024) { const op=await s.get("operations/"+ticket.uploadId);objects.set(op.storageKey,{bytes,etag:'"received"'});return op; }
  return {s,repo,uploads,options,receive,objects,deleted,grants,values};
}
test("direct upload publishes only after authoritative object verification and completion is retryable", async()=>{
  const f=fixture(), ticket=await f.uploads.start(actor,{filename:"Never Enough.pdf",bytes:8*1024*1024});
  assert.equal((await f.repo.list()).length,0);
  await assert.rejects(f.uploads.complete(actor,ticket.uploadId),{code:"UPLOAD_NOT_RECEIVED"});
  await f.receive(ticket);
  const first=await f.uploads.complete(actor,ticket.uploadId),again=await f.uploads.complete(actor,ticket.uploadId);
  assert.equal(first.id,again.id); const row=await f.repo.get(first.id);
  assert.equal(row.status,"published"); assert.deepEqual(row.keywords,[]);assert.equal(row.storageProvider,"cos");
  assert.equal((await f.s.list("audit")).length,1);
});
test("same-name confirmation precedes granting and overwrites retain manual keywords and scope",async()=>{
  const f=fixture(),ticket=await f.uploads.start(actor,{filename:"Never Enough.pdf",bytes:8*1024*1024});
  await f.receive(ticket); const {id}=await f.uploads.complete(actor,ticket.uploadId);
  await f.repo.editKeyword(id,{value:"音乐剧"});
  const raw=await f.s.get("resources/"+id);await f.s.put("resources/"+id,{...raw,department:"private",allowedUsers:[actor.id]});
  const before=await f.repo.get(id),conflict=await f.uploads.start(actor,{filename:before.filename,bytes:4});
  assert(conflict.conflict);assert.equal(f.grants.length,1);assert(!("storageKey" in conflict.conflict));
  const second=await f.uploads.start(actor,{filename:before.filename,bytes:4,overwrite:id,revision:before.updated});await f.receive(second,4);
  const result=await f.uploads.complete(actor,second.uploadId),row=await f.repo.get(id);
  assert.equal(row.department,"private");assert.deepEqual(row.allowedUsers,[actor.id]);assert.deepEqual(row.keywords,["音乐剧"]);
  assert.notEqual(row.storageKey,before.storageKey);assert(!result.cleanupPending);assert.equal(f.deleted.length,1);
  assert.equal(row.uploadGrantExpiresAt,0);assert(!row.storageKey.includes('/incoming/'));
});
test("failed index commit preserves the object and operation for a safe completion retry",async()=>{
  const f=fixture(),ticket=await f.uploads.start(actor,{filename:"record.txt",bytes:4});const op=await f.receive(ticket,4);
  const put=f.s.put;f.s.put=async(k,v)=>{if(k.startsWith("ready/"))throw Error("controlled write failure");return put(k,v);};
  await assert.rejects(f.uploads.complete(actor,ticket.uploadId));
  assert.equal((await f.repo.get(op.resourceId)).status,"draft");assert.equal(f.deleted.length,0);
  assert.equal((await f.s.get("operations/"+ticket.uploadId)).phase,"result-unconfirmed");
  f.s.put=put;await f.uploads.complete(actor,ticket.uploadId);assert.equal((await f.repo.get(op.resourceId)).status,"published");
});
test("wrong size, foreign operation, revocation and changed revisions cannot publish",async()=>{
  const f=fixture(),ticket=await f.uploads.start(actor,{filename:"record.txt",bytes:4});const op=await f.receive(ticket,3);
  await assert.rejects(f.uploads.complete(actor,ticket.uploadId),{code:"COS_OBJECT_SIZE_MISMATCH"});
  await assert.rejects(f.uploads.complete({...actor,id:"someone-else"},ticket.uploadId),{code:"NOT_FOUND"});
  await f.receive(ticket,4);
  const revoked=createDirectUploads({...f.options,reauthorize:async()=>({...actor,active:false})});
  await assert.rejects(revoked.complete(actor,ticket.uploadId),{code:"OFFICER_REQUIRED"});
  assert.equal(await f.repo.get(op.resourceId),null);
  await f.uploads.complete(actor,ticket.uploadId);
  const row=await f.repo.get(op.resourceId);
  const replacement=await f.uploads.start(actor,{filename:row.filename,bytes:4,overwrite:row.id,revision:row.updated});await f.receive(replacement,4);
  await f.s.put("resources/"+row.id,{...await f.s.get("resources/"+row.id),updated:"a-new-revision"});
  await assert.rejects(f.uploads.complete(actor,replacement.uploadId),{code:"FILE_CHANGED"});
  assert.equal((await f.repo.get(row.id)).storageKey,row.storageKey);
});
test("a commit that succeeds before its response fails is reconciled without deleting the published original",async()=>{
  const f=fixture(),ticket=await f.uploads.start(actor,{filename:"record.txt",bytes:4});const op=await f.receive(ticket,4);
  const publish=f.repo.publish.bind(f.repo);f.repo.publish=async(...args)=>{await publish(...args);throw Error("lost acknowledgement");};
  const result=await f.uploads.complete(actor,ticket.uploadId);
  assert.equal(result.id,op.resourceId);assert.equal((await f.repo.get(result.id)).status,"published");assert.equal(f.deleted.length,0);
});
test("revocation while issuing an upload ticket prevents delivery of the authorization",async()=>{
  const f=fixture();let revoked=false;
  f.options.cos.authorizeUpload=async()=>{revoked=true;return{url:"https://fixture/upload"};};
  const uploads=createDirectUploads({...f.options,reauthorize:async()=>({...actor,active:!revoked})});
  await assert.rejects(uploads.start(actor,{filename:"record.txt",bytes:4}),{code:"OFFICER_REQUIRED"});
  const operation=await f.s.get((await f.s.list("operations"))[0]);assert.equal(operation.phase,"authorization-failed");
  assert.equal((await f.repo.list()).length,0);
});
test('a deletion during promotion prevents overwrite publication and removes the unpublished final copy',async()=>{
  const f=fixture(),first=await f.uploads.start(actor,{filename:'delete-race.pdf',bytes:4});
  await f.receive(first,4);const {id}=await f.uploads.complete(actor,first.uploadId),old=await f.repo.get(id);
  const second=await f.uploads.start(actor,{filename:old.filename,bytes:4,overwrite:id,revision:old.updated});const pending=await f.receive(second,4);
  const promote=f.options.cos.promote;
  f.options.cos.promote=async(...args)=>{const copied=await promote(...args);f.objects.delete(old.storageKey);await f.repo.removeConfirmed(id,old.storageKey,actor.id);return copied;};
  await assert.rejects(f.uploads.complete(actor,second.uploadId),{code:'FILE_CHANGED'});
  assert.equal(await f.repo.get(id),null);assert(!f.objects.has(pending.publishedKey));
  await assert.rejects(f.uploads.complete(actor,first.uploadId),{code:'FILE_CHANGED'});
});

test('confirmed score names are validated before granting and bound to this upload version',async()=>{
  const f=fixture();
  for(const scoreSearch of [{originalTitle:'ほらね、',authorHint:'',confirmed:false},{originalTitle:'',authorHint:'',confirmed:true},{originalTitle:'a'.repeat(201),authorHint:'',confirmed:true}]) {
    await assert.rejects(f.uploads.start(actor,{filename:'你看.pdf',bytes:4,category:'score',scoreSearch}),{code:'INVALID_SCORE_SEARCH'});
  }
  assert.equal(f.grants.length,0);
  const confirmed={originalTitle:'ほらね、',authorHint:'松下耕',confirmed:true};
  await assert.rejects(f.uploads.start(actor,{filename:'test.pdf',bytes:4,category:'archive',scoreSearch:confirmed}),{code:'INVALID_SCORE_SEARCH'});
  const first=await f.uploads.start(actor,{filename:'你看.pdf',bytes:4,category:'score',scoreSearch:confirmed});
  await f.receive(first,4);const {id}=await f.uploads.complete(actor,first.uploadId);
  let row=await f.repo.get(id);assert.deepEqual(row.scoreSearch,confirmed);
  const second=await f.uploads.start(actor,{filename:'你看.pdf',bytes:4,category:'score',overwrite:id,revision:row.updated});
  await f.receive(second,4);await f.uploads.complete(actor,second.uploadId);
  row=await f.repo.get(id);assert.equal(row.scoreSearch,null);assert.notEqual(row.documentVersion,first.uploadId);
});

test('ZIP origin is validated before grant, persists through completion and clears on ordinary replacement',async()=>{
  const f=fixture();
  await assert.rejects(f.uploads.start(actor,{filename:'a.txt',bytes:10,archiveOrigin:{archive:'包.zip',path:'../escape.txt'}}),{code:'ARCHIVE_PATH_INVALID'});
  const origin={archive:'包.zip',path:'年度/策划/a.txt'};
  const ticket=await f.uploads.start(actor,{filename:'a.txt',bytes:10,archiveOrigin:origin});await f.receive(ticket,10);
  const saved=await f.uploads.complete(actor,ticket.uploadId);let row=await f.repo.get(saved.id);
  assert.deepEqual(row.archiveOrigin,origin);assert(!row.storageKey.includes('年度'));
  const replacement=await f.uploads.start(actor,{filename:'a.txt',bytes:11,overwrite:row.id,revision:row.updated});await f.receive(replacement,11);
  await f.uploads.complete(actor,replacement.uploadId);row=await f.repo.get(saved.id);assert.equal(row.archiveOrigin,null);
});
