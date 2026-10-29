import { createHash } from "node:crypto";
import { createDocumentIngress } from "./document-ingress.mjs";
import { generateDocumentMetadata } from "./document-generator.mjs";
import { documentBudget, encryptedRecordBytes } from "./document-budget.mjs";
import { generationActive, initialGeneration } from "./document-generation-state.mjs";
import { AccessError, resourceAllowed } from "./policy.mjs";
const fail = (code,status=409) => {throw new AccessError(code,status);};
export function createDocumentGeneration({store,repo,model,configured=true,clock=Date.now}) {
  const locks=new Map(), running=new Map();
  function unavailable(diagnostic){const error=new AccessError("NOT_FOUND",404);error.diagnostic=diagnostic;throw error;}
  async function authorize(actor,version) {
    if(!/^[a-f0-9-]{36}$/.test(version||""))fail("NOT_FOUND",404);
    const operation=await store.get("operations/"+version);
    if(!operation)unavailable("DOCUMENT_UPLOAD_OPERATION_MISSING");
    if(operation.type!=="cos-upload")unavailable("DOCUMENT_UPLOAD_OPERATION_INVALID");
    const resource=await repo.get(operation.resourceId);
    if(!resource)unavailable("DOCUMENT_RESOURCE_MISSING");
    if(!resourceAllowed(actor,resource,"metadata"))unavailable("DOCUMENT_RESOURCE_ACCESS_DENIED");
    if(resource.documentVersion!==version || resource.storageKey!==(operation.publishedKey||operation.storageKey))fail("FILE_CHANGED");
    return {operation,resource};
  }
  async function write(context,state,extra={}) {
    const previous=await store.get("document-jobs/"+context.version);
    if(previous && previous.id!==context.id)fail("FILE_CHANGED");
    await store.put("document-jobs/"+context.version,{...previous,...extra,state,updated:new Date(clock()).toISOString()});
  }
  const ingress=createDocumentIngress({clock,beforeParse:async({sha256,context})=>{
    if(sha256!==context.sha256)fail("DOCUMENT_SOURCE_MISMATCH");
  },afterParse:async({filename,source,document,context})=>{
    const actor=await context.reauthorize();await authorize(actor,context.version);
    const budget=documentBudget(document.textBytes),counts={sections:document.sections.length,tables:document.sections.filter(s=>s.kind==="table").length,textBytes:document.textBytes};
    await write(context,"generating",counts);
    // Count the in-flight compact status and resource binding as well as the
    // encrypted result; after completion the status record is deleted.
    const reservedBytes=encryptedRecordBytes(await store.get("document-jobs/"+context.version))+512;
    const makeRecord=value=>({state:"complete",version:context.version,resourceId:context.resourceId,sourceSha256:context.sha256,
      summary:value.summary,automaticKeywords:value.keywords.map(value=>({id:"auto-"+createHash("sha256").update(value.normalize("NFC")).digest("hex").slice(0,32),value})),
      readingIssues:value.reading_issues,model:model.model,budget,counts,usage:value.usage||{promptTokens:9999999,completionTokens:9999999,rounds:32,toolCalls:96,reparses:2},completedAt:new Date(clock()).toISOString()});
    const value=await generateDocumentMetadata({filename,source,document,model,budget,
      signal:AbortSignal.timeout(Math.max(1,context.deadline-clock())),fits:value=>encryptedRecordBytes(makeRecord(value))+reservedBytes<=budget.maxBytes});
    const fresh=await context.reauthorize();await authorize(fresh,context.version);
    await write(context,"saving",counts);
    const record={...makeRecord(value),usage:value.usage};
    if(encryptedRecordBytes(record)+reservedBytes>budget.maxBytes)fail("DOCUMENT_OUTPUT_BUDGET");
    await store.put("document-results/"+context.version,record);
    try {await authorize(await context.reauthorize(),context.version);}
    catch(error){await store.delete("document-results/"+context.version);throw error;}
    // Only the final compact result remains. No transcript or checkpoint in Blob.
    await store.delete("document-jobs/"+context.version).catch(()=>{});
  }});
  async function startInternal(actor,{version,conversation},reauthorize) {
    if(conversation!==version)fail("DOCUMENT_GENERATION_SESSION",400);
    const {operation,resource}=await authorize(actor,version);
    if(resource.generation?.state==="complete")return {complete:true};
    const eligibility=initialGeneration(resource.filename,resource.bytes,configured);
    if(eligibility.state!=="waiting_file")fail(eligibility.code,400);
    if(!operation.sha256 || operation.sha256!==resource.sha256)fail("DOCUMENT_SOURCE_UNVERIFIED");
    const previous=await store.get("document-jobs/"+version);
    if(previous && generationActive(previous.state) && previous.deadline>clock()) {
      if(previous.actorId===actor.id && previous.state==="receiving") {
        try {ingress.status(actor.id,previous.id);return previous.ticket;}catch(error){if(error.code!=="DOCUMENT_CHANNEL_TASK_NOT_FOUND")throw error;}
      } else fail("DOCUMENT_GENERATION_RUNNING");
    }
    const context={version,resourceId:resource.id,sha256:operation.sha256,reauthorize,deadline:clock()+15*60*1000};
    const ticket=ingress.start(actor.id,{filename:resource.filename,bytes:resource.bytes},context);context.id=ticket.id;
    try {await store.put("document-jobs/"+version,{id:ticket.id,version,resourceId:resource.id,actorId:actor.id,state:"receiving",
      deadline:context.deadline,ticket,updated:new Date(clock()).toISOString()});}
    catch(error){ingress.remove(actor.id,ticket.id);throw error;}
    return ticket;
  }
  return {
    async start(actor,input,reauthorize) {
      if(locks.has(input.version))fail("DOCUMENT_GENERATION_RUNNING");
      const promise=startInternal(actor,input,reauthorize);locks.set(input.version,promise);
      try{return await promise;}finally{locks.delete(input.version);}
    },
    async receive(actor,{version,id,index,data}) {
      const job=await store.get("document-jobs/"+version);
      if(!job || job.actorId!==actor.id || job.id!==id)fail("NOT_FOUND",404);
      return ingress.receive(actor.id,id,index,data);
    },
    async finish(actor,{version,id},reauthorize) {
      if(running.has(version)) {const owner=await store.get("document-jobs/"+version);if(owner?.actorId!==actor.id||owner?.id!==id)fail("NOT_FOUND",404);return running.get(version);}
      const {resource}=await authorize(actor,version);
      if(resource.generation?.state==="complete")return resource.generation;
      const job=await store.get("document-jobs/"+version);
      if(!job || job.actorId!==actor.id || job.id!==id)fail("NOT_FOUND",404);
      // Validate all chunks before recording backend ownership.
      const received=ingress.status(actor.id,id);
      if(received.state!=="receiving" || received.receivedBytes!==received.totalBytes)fail("DOCUMENT_CHANNEL_INCOMPLETE");
      const context={version,id};
      const promise=(async()=>{
        try {
          await write(context,"parsing");
          await ingress.finish(actor.id,id);
          return (await repo.get(resource.id))?.generation;
        }catch(error){
          // A compact terminal error is recoverable through an explicit reselect.
          const current=await repo.get(resource.id).catch(()=>null);
          if(current?.documentVersion===version)await write(context,"failed",{code:/^[A-Z_]+$/.test(error.code)?error.code:"DOCUMENT_GENERATION_FAILED"}).catch(()=>{});
          else {await store.delete("document-jobs/"+version).catch(()=>{});await store.delete("document-results/"+version).catch(()=>{});}
          throw error;
        }finally {try{ingress.remove(actor.id,id);}catch{}running.delete(version);}
      })();
      running.set(version,promise);return promise;
    },
  };
}
