import { createHash, randomUUID } from "node:crypto";
import { extractDocumentText, documentFormat, DocumentTextError } from "./document-text.mjs";

export const DOCUMENT_CHUNK_BYTES = 512 * 1024;
export const DOCUMENT_SOURCE_LIMIT = 100 * 1024 * 1024;
const fail = code => { throw new DocumentTextError(code); };

// Makers session affinity keeps these short-lived buffers in the Agent runtime.
// No original, extracted body or checkpoint is written to the business Blob.
export function createDocumentIngress({ clock = Date.now, ttl = 5 * 60 * 1000,
  maxBufferedBytes = DOCUMENT_SOURCE_LIMIT, beforeParse = async () => {}, afterParse = async () => {} } = {}) {
  const tasks = new Map();
  function release(task) {
    for (const part of task.parts) part?.fill(0);
    task.parts = []; task.buffered = 0;
  }
  function sweep() {
    for (const [id, task] of tasks) if (task.expires <= clock() && (!task.running || ["complete","failed"].includes(task.state))) {
      release(task); tasks.delete(id);
    }
  }
  function lookup(id, actorId) {
    sweep();
    const task = tasks.get(id);
    if (!task || task.actorId !== actorId) fail("DOCUMENT_CHANNEL_TASK_NOT_FOUND");
    return task;
  }
  return {
    start(actorId, { filename, bytes }, context) {
      sweep(); documentFormat(filename);
      if (!actorId || !Number.isSafeInteger(bytes) || bytes <= 0 || bytes > DOCUMENT_SOURCE_LIMIT) fail("DOCUMENT_TOO_LARGE");
      if (tasks.size >= 32 || [...tasks.values()].filter(t=>!["complete","failed"].includes(t.state)).reduce((n,t)=>n+t.bytes,0)+bytes > maxBufferedBytes) fail("DOCUMENT_CHANNEL_BUSY");
      const id = randomUUID();
      tasks.set(id,{id,actorId,filename,bytes,context,parts:[],buffered:0,receivedBytes:0,state:"receiving",expires:clock()+ttl});
      return {id,chunkBytes:DOCUMENT_CHUNK_BYTES,chunks:Math.ceil(bytes/DOCUMENT_CHUNK_BYTES),expiresAt:clock()+ttl};
    },
    receive(actorId, id, index, data) {
      const task = lookup(id,actorId), count = Math.ceil(task.bytes/DOCUMENT_CHUNK_BYTES);
      if (task.state !== "receiving" || !Number.isSafeInteger(index) || index < 0 || index >= count || !(data instanceof Uint8Array)) fail("DOCUMENT_CHANNEL_INPUT_INVALID");
      const expected = index === count-1 ? task.bytes-index*DOCUMENT_CHUNK_BYTES : DOCUMENT_CHUNK_BYTES;
      if (data.length !== expected) fail("DOCUMENT_CHANNEL_CHUNK_SIZE");
      if (task.parts[index]) {
        if (!Buffer.from(task.parts[index]).equals(Buffer.from(data))) fail("DOCUMENT_CHANNEL_CHUNK_CONFLICT");
      } else { task.parts[index] = Uint8Array.from(data); task.buffered += data.length; task.receivedBytes += data.length; }
      task.expires = clock()+ttl;
      return {id,receivedBytes:task.buffered,totalBytes:task.bytes};
    },
    async finish(actorId, id, onParsed = async () => {}) {
      const task = lookup(id,actorId);
      if (task.running) return task.running;
      if (task.state !== "receiving") return task.result;
      if (task.buffered !== task.bytes) fail("DOCUMENT_CHANNEL_INCOMPLETE");
      // Await the job in the request handler: no detached Promise or browser-side
      // orchestration after parsing. Cloud disconnect behavior still needs testing.
      task.running = (async()=>{
        let source;
        try {
          source = new Uint8Array(task.bytes);
          let offset=0;
          for(const part of task.parts){source.set(part,offset);offset+=part.length;}
          release(task); task.state = "parsing";
          const sha256 = createHash("sha256").update(source).digest("hex");
          await beforeParse({id,actorId,sha256,source,context:task.context});
          const document = await extractDocumentText({filename:task.filename,data:source});
          task.parsed = {format:document.format,sections:document.sections.length,textBytes:document.textBytes,
            tables:document.sections.filter(s=>s.kind==="table").length,warnings:document.quality.warnings};
          task.state = "parsed";
          await onParsed({id,sha256,bytes:task.bytes,format:document.format});
          // Expose only counts to the probe. A real job can consume the parsed
          // document and task-local source through the injected continuation.
          const continuation = await afterParse({id,actorId,filename:task.filename,source,document,context:task.context});
          task.result = {id,state:"complete",sha256,bytes:task.bytes,receivedBytes:task.receivedBytes,totalBytes:task.bytes,
            ...task.parsed,...(continuation?{continuation}:{})};
          task.state = "complete"; return task.result;
        } catch(error) {
          const failedStage = task.state;
          task.state = "failed"; task.result = {id,state:"failed",code:error.code||"DOCUMENT_PARSE_FAILED",
            failedStage,receivedBytes:task.receivedBytes,totalBytes:task.bytes,...task.parsed};
          throw error;
        } finally {
          source?.fill(0); release(task); task.context=null; task.expires=clock()+ttl;
        }
      })();
      return task.running;
    },
    status(actorId,id) {
      const task=lookup(id,actorId);
      return task.result || {id,state:task.state,receivedBytes:task.receivedBytes,totalBytes:task.bytes,...task.parsed};
    },
    remove(actorId,id) {
      const task=lookup(id,actorId);
      if (task.running && !["complete","failed"].includes(task.state)) fail("DOCUMENT_CHANNEL_BUSY");
      release(task);tasks.delete(id);
    },
  };
}
