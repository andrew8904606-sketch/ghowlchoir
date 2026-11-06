import { createHash, randomUUID } from "node:crypto";
import { createDocumentIngress } from "./document-ingress.mjs";
import { generateDocumentMetadata } from "./document-generator.mjs";
import { generateScoreMetadata } from "./score-generator.mjs";
import { documentBudget, encryptedRecordBytes } from "./document-budget.mjs";
import { generationActive, initialGeneration } from "./document-generation-state.mjs";
import { AccessError, resourceAllowed } from "./policy.mjs";
import { summaryBinding } from "./resource-summary.mjs";
import { confirmedScoreSearch,scoreSearchHint as validateScoreHint } from "./score-search-input.mjs";
const fail = (code,status=409) => {throw new AccessError(code,status);};
export function createDocumentGeneration({store,repo,model,readStoredSource,configured=true,clock=Date.now}) {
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
  const makeRecord=(context,value)=>({version:context.version,resourceId:context.resourceId,sourceSha256:context.sha256,
    summary:value.summary,automaticKeywords:value.keywords.map(value=>({id:"auto-"+createHash("sha256").update(value.normalize("NFC")).digest("hex").slice(0,32),value})),
    readingIssues:value.reading_issues,...(value.summarySource?{summarySource:value.summarySource,summaryReviewRequired:true}:{}),
    ...(value.scoreSearchResult?{scoreSearchResult:value.scoreSearchResult}:{})});
  async function fits(context,value,maxBytes) {
    const edit=await store.get("summary-edits/"+context.resourceId);
    const resource=await repo.get(context.resourceId);
    return encryptedRecordBytes(makeRecord(context,value))+512+(resource?.scoreSearch?encryptedRecordBytes(resource.scoreSearch):0)+
      (edit&&resource&&edit.binding===summaryBinding(resource)?encryptedRecordBytes(edit):0)<=maxBytes;
  }
  async function saveResult(context,value,maxBytes) {
    await authorize(await context.reauthorize(),context.version);
    await write(context,"saving");
    if(!await fits(context,value,maxBytes))fail("DOCUMENT_OUTPUT_BUDGET");
    await store.put("document-results/"+context.version,makeRecord(context,value));
    try{await authorize(await context.reauthorize(),context.version);}
    catch(error){await store.delete("document-results/"+context.version);throw error;}
    await store.delete("document-jobs/"+context.version).catch(()=>{});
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
    const value=await generateDocumentMetadata({filename,source,document,model,budget,
      signal:AbortSignal.timeout(Math.max(1,context.deadline-clock())),fits:value=>encryptedRecordBytes(makeRecord(context,value))+reservedBytes<=budget.maxBytes});
    await saveResult(context,value,budget.maxBytes);
  }});
  async function startInternal(actor,{version,conversation,retryScoreSearch=false,scoreSearch,scoreSearchHint},reauthorize) {
    if(conversation!==version)fail("DOCUMENT_GENERATION_SESSION",400);
    const {operation,resource}=await authorize(actor,version);
    if(typeof retryScoreSearch!=="boolean" || retryScoreSearch&&resource.category!=="score")fail("INVALID_INPUT",400);
    const retryClues=retryScoreSearch?confirmedScoreSearch(scoreSearch):null;
    const retryHint=retryScoreSearch?validateScoreHint(scoreSearchHint):"";
    if(resource.generation?.state==="complete"&&!retryScoreSearch)return {complete:true};
    const eligibility=initialGeneration(resource.filename,resource.bytes,configured,resource.category);
    if(eligibility.state!=="waiting_file")fail(eligibility.code,400);
    if(resource.category!=="score"&&(!operation.sha256 || operation.sha256!==resource.sha256))fail("DOCUMENT_SOURCE_UNVERIFIED");
    const previous=await store.get("document-jobs/"+version);
    if(previous && generationActive(previous.state) && previous.deadline>clock()) {
      if(previous.actorId===actor.id && previous.method==="score-search")return previous.ticket;
      if(previous.actorId===actor.id && previous.state==="receiving") {
        try {ingress.status(actor.id,previous.id);return previous.ticket;}catch(error){if(error.code!=="DOCUMENT_CHANNEL_TASK_NOT_FOUND")throw error;}
      } else fail("DOCUMENT_GENERATION_RUNNING");
    }
    if(resource.category==="score") {
      const id=randomUUID(),ticket={id,method:"score-search"};
      await store.put("document-jobs/"+version,{id,version,resourceId:resource.id,actorId:actor.id,method:"score-search",state:"searching",
        deadline:clock()+15*60*1000,ticket,...(retryScoreSearch?{scoreSearch:retryClues,scoreSearchHint:retryHint}:{}),updated:new Date(clock()).toISOString()});
      return ticket;
    }
    const context={version,resourceId:resource.id,sha256:operation.sha256,reauthorize,deadline:clock()+15*60*1000};
    const ticket=ingress.start(actor.id,{filename:resource.filename,bytes:resource.bytes},context);context.id=ticket.id;
    try {await store.put("document-jobs/"+version,{id:ticket.id,version,resourceId:resource.id,actorId:actor.id,state:"receiving",
      deadline:context.deadline,ticket,updated:new Date(clock()).toISOString()});}
    catch(error){ingress.remove(actor.id,ticket.id);throw error;}
    return ticket;
  }
  return {
    async refreshStored(actor,{version},reauthorize) {
      const {operation,resource}=await authorize(actor,version);
      if(resource.category==="score") {
        const ticket=await this.start(actor,{version,conversation:version,retryScoreSearch:true,scoreSearch:resource.scoreSearch},reauthorize);
        return this.finish(actor,{version,id:ticket.id},reauthorize);
      }
      if(locks.has(version)||running.has(version))fail("DOCUMENT_GENERATION_RUNNING");
      const previous=await store.get("document-jobs/"+version);
      if(previous&&generationActive(previous.state)&&previous.deadline>clock())fail("DOCUMENT_GENERATION_RUNNING");
      const eligibility=initialGeneration(resource.filename,resource.bytes,configured,resource.category);
      if(eligibility.state!=="waiting_file")fail(eligibility.code,400);
      if(!readStoredSource||resource.storageProvider!=="cos"||!operation.sha256||operation.sha256!==resource.sha256)fail("DOCUMENT_SOURCE_UNVERIFIED");
      // Hold the per-version admission lock before asynchronous source reads.
      if(locks.has(version)||running.has(version))fail("DOCUMENT_GENERATION_RUNNING");
      locks.set(version,true);
      let source,ticket;
      try {
        const context={version,resourceId:resource.id,sha256:operation.sha256,reauthorize,deadline:clock()+15*60*1000};
        ticket=ingress.start(actor.id,{filename:resource.filename,bytes:resource.bytes},context);context.id=ticket.id;
        await store.put("document-jobs/"+version,{id:ticket.id,actorId:actor.id,resourceId:resource.id,state:"parsing",deadline:context.deadline});
        source=await readStoredSource(await reauthorize(),resource);
        if(source.byteLength!==resource.bytes)fail("DOCUMENT_SOURCE_MISMATCH");
        for(let index=0;index<ticket.chunks;index++)await ingress.receive(actor.id,ticket.id,index,source.subarray(index*ticket.chunkBytes,(index+1)*ticket.chunkBytes));
        await ingress.finish(actor.id,ticket.id);
        return (await repo.get(resource.id))?.generation;
      } finally {
        source?.fill(0);if(ticket){try{ingress.remove(actor.id,ticket.id);}catch{}await store.delete("document-jobs/"+version).catch(()=>{});}
        locks.delete(version);
      }
    },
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
      const job=await store.get("document-jobs/"+version);
      if(resource.generation?.state==="complete"&&(!job||job.method!=="score-search"))return resource.generation;
      if(!job || job.actorId!==actor.id || job.id!==id)fail("NOT_FOUND",404);
      if(job.method==="score-search") {
        if(running.has(version))return running.get(version);
        const context={version,id,resourceId:resource.id,sha256:resource.sha256||null,reauthorize};
        const promise=(async()=>{
          try {
            if(job.deadline<=clock())fail("DOCUMENT_MODEL_TIMEOUT");
            // A ceiling, not an allocation: store only actual lyrics and compact
            // provenance, while leaving room for the existing manual summary.
            const maxBytes=100*1024;
            const value=await generateScoreMetadata({filename:resource.filename,scoreSearch:Object.hasOwn(job,"scoreSearch")?job.scoreSearch:resource.scoreSearch,model,
              scoreSearchHint:job.scoreSearchHint,
              signal:AbortSignal.timeout(Math.max(1,job.deadline-clock())),fits:value=>encryptedRecordBytes(makeRecord(context,value))+512<=maxBytes,
              onProgress:phase=>write(context,"searching",{searchPhase:phase})});
            // A repeat search that finds no lyric text must not erase a
            // previously sourced lyric result. No temporary search state persists.
            if(Object.hasOwn(job,"scoreSearch")&&["sources-only","needs-identity"].includes(value.scoreSearchResult.status)) {
              const previous=await store.get("document-results/"+version);
              if(previous?.resourceId===resource.id&&previous.sourceSha256===context.sha256&&["lyrics","partial"].includes(previous.scoreSearchResult?.status))
                return {...resource.generation,retainedPrevious:true};
            }
            await saveResult(context,value,maxBytes);
            return (await repo.get(resource.id))?.generation;
          } finally {running.delete(version);await store.delete("document-jobs/"+version).catch(()=>{});}
        })();
        running.set(version,promise);return promise;
      }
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
          // Failure details are returned to the upload page, not kept as archive metadata.
          const current=await repo.get(resource.id).catch(()=>null);
          await store.delete("document-jobs/"+version).catch(()=>{});
          if(current?.documentVersion!==version)await store.delete("document-results/"+version).catch(()=>{});
          throw error;
        }finally {try{ingress.remove(actor.id,id);}catch{}running.delete(version);}
      })();
      running.set(version,promise);return promise;
    },
  };
}
