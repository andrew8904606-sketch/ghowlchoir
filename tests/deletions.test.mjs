import test from 'node:test';
import assert from 'node:assert/strict';
import {createDeletions} from '../apps/workspace/lib/deletions.mjs';
import {createRepository} from '../apps/workspace/lib/repository.mjs';
import {AccessError} from '../apps/workspace/lib/policy.mjs';
const actor={id:'officer',active:true,isOfficer:true,department:'operations',validUntil:'2099-01-01',mode:'live',admin:false};
async function fixture(){
 const values=new Map(),objects=new Set(['archives/original.pdf']),calls=[];
 const store={get:async key=>values.has(key)?structuredClone(values.get(key)):null,put:async(key,value)=>{values.set(key,structuredClone(value));},list:async prefix=>[...values.keys()].filter(k=>k.startsWith(prefix+'/'))};
 const repo=createRepository(store),row={id:'resource',filename:'策划案.pdf',storageProvider:'cos',storageKey:'archives/original.pdf',department:'all',updated:'2026-10-28T00:00:00.000Z',uploadGrantExpiresAt:0};
 await repo.reserve(row);await repo.publish(row.id,actor.id);await repo.editKeyword(row.id,{value:'音乐会'});
 const cos={assertLocation(){},check:async()=>{calls.push('check');},confirmBucket:async()=>{calls.push('bucket');},remove:async(a,r)=>{calls.push('delete');objects.delete(r.storageKey);},head:async(a,r)=>{calls.push('head');if(!objects.has(r.storageKey))throw new AccessError('SOURCE_NOT_FOUND',404);return{bytes:4,etag:'original'};}};
 const options={repo,cos,reauthorize:async()=>actor};
 return{values,store,repo,row,cos,calls,objects,options,service:createDeletions(options)};
}
test('confirmed COS deletion removes the original and permanently hides the index for all officers',async()=>{
 const f=await fixture();assert.deepEqual(await f.service.remove(actor,f.row.id,f.row.updated),{ok:true});
 assert(!f.objects.has(f.row.storageKey));assert.equal(await f.repo.get(f.row.id),null);
 assert.deepEqual(f.calls,['check','head','delete','head','bucket']);
 assert.equal((await f.store.get('withdrawals/'+f.row.id)).deleted,true);
 await assert.rejects(f.repo.replace(f.row.id,f.row.storageKey,{storageKey:'replacement'}),{code:'FILE_CHANGED'});
 await f.repo.publish(f.row.id,actor.id);assert.equal(await f.repo.get(f.row.id),null);
});
test('failed COS deletion keeps the original, visible index and manual keywords',async()=>{
 const f=await fixture();f.cos.remove=async()=>{throw new AccessError('COS_AUTH_FAILED',503);};
 await assert.rejects(f.service.remove(actor,f.row.id,f.row.updated),{code:'COS_AUTH_FAILED'});
 assert(f.objects.has(f.row.storageKey));assert.equal((await f.repo.get(f.row.id)).status,'published');
 assert.deepEqual((await f.repo.get(f.row.id)).keywords,['音乐会']);assert.equal(await f.store.get('withdrawals/'+f.row.id),null);
});
test('lost delete acknowledgement is reconciled by HEAD; lost index acknowledgement is reconciled by reread',async()=>{
 const f=await fixture();f.cos.remove=async(a,r)=>{f.objects.delete(r.storageKey);throw new AccessError('COS_TIMEOUT',503);};
 const remove=f.repo.removeConfirmed.bind(f.repo);f.repo.removeConfirmed=async(...args)=>{await remove(...args);throw Error('lost acknowledgement');};
 assert.deepEqual(await f.service.remove(actor,f.row.id,f.row.updated),{ok:true});assert.equal(await f.repo.get(f.row.id),null);
});
test('index cleanup failure preserves the record and can be retried after the original is gone',async()=>{
 const f=await fixture(),put=f.store.put;f.store.put=async(key,value)=>{if(key.startsWith('withdrawals/'))throw Error('controlled index failure');return put(key,value);};
 await assert.rejects(f.service.remove(actor,f.row.id,f.row.updated),{code:'DELETE_INDEX_CLEANUP_FAILED'});
 assert(!f.objects.has(f.row.storageKey));assert.equal((await f.repo.get(f.row.id)).status,'published');
 f.store.put=put;await f.service.remove(actor,f.row.id,f.row.updated);assert.equal(await f.repo.get(f.row.id),null);
});
test('unconfirmed verification preserves the index for a later retry',async()=>{
 const f=await fixture(),head=f.cos.head;f.cos.head=async(a,row)=>{if(row.storageKey.includes('/incoming/'))throw new AccessError('SOURCE_NOT_FOUND',404);throw new AccessError('COS_TIMEOUT',503);};
 await assert.rejects(f.service.remove(actor,f.row.id,f.row.updated),{code:'DELETE_UNCONFIRMED'});
 assert.equal((await f.repo.get(f.row.id)).status,'published');f.cos.head=head;
 await f.service.remove(actor,f.row.id,f.row.updated);assert.equal(await f.repo.get(f.row.id),null);
});
test('a failed incoming-copy cleanup leaves the published original and index usable',async()=>{
 const f=await fixture(),incoming='archives/incoming/original.pdf';f.objects.add(incoming);
 f.cos.remove=async(a,row)=>{if(row.storageKey===incoming)throw new AccessError('COS_AUTH_FAILED',503);f.objects.delete(row.storageKey);};
 await assert.rejects(f.service.remove(actor,f.row.id,f.row.updated),{code:'COS_AUTH_FAILED'});
 assert(f.objects.has(f.row.storageKey));assert.equal((await f.repo.get(f.row.id)).status,'published');
});
test('stale revisions, unsafe buckets, active legacy grants and revocation never delete originals',async()=>{
 const stale=await fixture();await assert.rejects(stale.service.remove(actor,stale.row.id,'stale'),{code:'FILE_CHANGED'});assert.deepEqual(stale.calls,[]);
 const active=await fixture();await active.store.put('resources/'+active.row.id,{...await active.store.get('resources/'+active.row.id),uploadGrantExpiresAt:Date.now()+60000});
 await assert.rejects(active.service.remove(actor,active.row.id,active.row.updated),{code:'DELETE_UPLOAD_ACTIVE'});assert.deepEqual(active.calls,[]);
 const unsafe=await fixture();unsafe.cos.check=async()=>{throw new AccessError('COS_CONFIG_UNSAFE',503);};await assert.rejects(unsafe.service.remove(actor,unsafe.row.id,unsafe.row.updated),{code:'COS_CONFIG_UNSAFE'});assert(unsafe.objects.size);
 const missingBucket=await fixture();missingBucket.cos.confirmBucket=async()=>{throw new AccessError('COS_BUCKET_NOT_FOUND',503);};await assert.rejects(missingBucket.service.remove(actor,missingBucket.row.id,missingBucket.row.updated),{code:'COS_BUCKET_NOT_FOUND'});assert.equal((await missingBucket.repo.get(missingBucket.row.id)).status,'published');
 const revoked=await fixture();await assert.rejects(createDeletions({...revoked.options,reauthorize:async()=>({...actor,active:false})}).remove(actor,revoked.row.id,revoked.row.updated),{code:'OFFICER_REQUIRED'});assert(!revoked.calls.includes('delete'));
 const privateFile=await fixture();await privateFile.store.put('resources/'+privateFile.row.id,{...await privateFile.store.get('resources/'+privateFile.row.id),department:'private'});
 await assert.rejects(privateFile.service.remove(actor,privateFile.row.id,privateFile.row.updated),{code:'NOT_FOUND'});assert.deepEqual(privateFile.calls,[]);
});
