import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createDocumentIngress, DOCUMENT_CHUNK_BYTES } from "../apps/workspace/lib/document-ingress.mjs";

import { largeTextPdf } from "./helpers/large-text-pdf.mjs";

test("Agent ingress accepts an original above 6MiB through bounded chunks and parses it once",async()=>{
  let calls=0;
  const ingress=createDocumentIngress({afterParse:async({document})=>{calls++;assert(document.sections[0].text.includes("CHANNEL-731"));}});
  const data=largeTextPdf(), ticket=ingress.start("actor-a",{filename:"large.pdf",bytes:data.length});
  assert(data.length>6*1024*1024);assert.equal(ticket.chunkBytes,DOCUMENT_CHUNK_BYTES);
  for(let i=0;i<ticket.chunks;i++){
    const chunk=data.subarray(i*ticket.chunkBytes,Math.min(data.length,(i+1)*ticket.chunkBytes));
    assert(chunk.length<=512*1024);ingress.receive("actor-a",ticket.id,i,chunk);
  }
  const [first,second]=await Promise.all([ingress.finish("actor-a",ticket.id),ingress.finish("actor-a",ticket.id)]);
  assert.equal(first.sha256,createHash("sha256").update(data).digest("hex"));
  assert.equal(second.state,"complete");assert.equal(calls,1);assert.equal(first.sections,1);
  assert(!JSON.stringify(first).includes("CHANNEL-731"));
  ingress.remove("actor-a",ticket.id);
  assert.throws(()=>ingress.status("actor-a",ticket.id),{code:"DOCUMENT_CHANNEL_TASK_NOT_FOUND"});
});

test("replayed chunks are idempotent and incomplete, oversized, foreign or conflicting chunks fail",async()=>{
  const ingress=createDocumentIngress(), ticket=ingress.start("actor-a",{filename:"test.txt",bytes:3});
  assert.throws(()=>ingress.receive("actor-b",ticket.id,0,new Uint8Array([1,2,3])),{code:"DOCUMENT_CHANNEL_TASK_NOT_FOUND"});
  await assert.rejects(ingress.finish("actor-a",ticket.id),{code:"DOCUMENT_CHANNEL_INCOMPLETE"});
  assert.throws(()=>ingress.receive("actor-a",ticket.id,0,new Uint8Array([1,2])),{code:"DOCUMENT_CHANNEL_CHUNK_SIZE"});
  ingress.receive("actor-a",ticket.id,0,new TextEncoder().encode("abc"));
  assert.equal(ingress.receive("actor-a",ticket.id,0,new TextEncoder().encode("abc")).receivedBytes,3);
  assert.throws(()=>ingress.receive("actor-a",ticket.id,0,new TextEncoder().encode("xyz")),{code:"DOCUMENT_CHANNEL_CHUNK_CONFLICT"});
  assert.throws(()=>ingress.receive("actor-a",ticket.id,-1,new Uint8Array()),{code:"DOCUMENT_CHANNEL_INPUT_INVALID"});
});

test("post-parse continuation stays on the server and source buffers are zeroed after completion",async()=>{
  let proceed, reached;const gate=new Promise(resolve=>{proceed=resolve;}),parsed=new Promise(resolve=>{reached=resolve;});
  let retained;
  const ingress=createDocumentIngress({afterParse:async({source})=>{retained=source;reached();await gate;}});
  const ticket=ingress.start("actor-a",{filename:"test.txt",bytes:3});
  ingress.receive("actor-a",ticket.id,0,new TextEncoder().encode("abc"));
  const job=ingress.finish("actor-a",ticket.id);
  await parsed;assert.equal(ingress.status("actor-a",ticket.id).state,"parsed");
  assert.throws(()=>ingress.remove("actor-a",ticket.id),{code:"DOCUMENT_CHANNEL_BUSY"});
  proceed();await job;assert(retained.every(b=>b===0));
});

test("expired tasks and finished capacity are reclaimed without a persistent source copy",async()=>{
  let now=0;const ingress=createDocumentIngress({clock:()=>now,ttl:10,maxBufferedBytes:3});
  const t=ingress.start("actor-a",{filename:"test.txt",bytes:3});
  assert.throws(()=>ingress.start("actor-a",{filename:"other.txt",bytes:1}),{code:"DOCUMENT_CHANNEL_BUSY"});
  ingress.receive("actor-a",t.id,0,new TextEncoder().encode("abc"));await ingress.finish("actor-a",t.id);
  assert(ingress.start("actor-a",{filename:"next.txt",bytes:3}));
  now=20;assert.throws(()=>ingress.status("actor-a",t.id),{code:"DOCUMENT_CHANNEL_TASK_NOT_FOUND"});
});
