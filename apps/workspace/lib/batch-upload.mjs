import { DOCUMENT_FORMATS } from "./document-generation-state.mjs";
export const BATCH_MAX_FILES=100;
// Smooth starts below the application's 120/minute admission limit. Individual
// model turns retain provider-side backoff; a job is not one model request.
export const BATCH_MIN_START_INTERVAL=600;
export const BATCH_MAX_CONCURRENCY=16;
export class BatchUploadError extends Error {
  constructor(code,requestId){super(code);this.code=code;this.requestId=requestId;}
}
export function batchLimits(env={}) {
  const bounded=(value,fallback,max)=>/^\d+$/.test(value||"")?Math.max(1,Math.min(max,Number(value))):fallback;
  return {generationConcurrency:bounded(env.CHOIR_BATCH_GENERATION_CONCURRENCY,8,BATCH_MAX_CONCURRENCY),sourceBytes:100*1024*1024,maxFiles:BATCH_MAX_FILES};
}
export function generationSourceBytes(entry) {return entry.category==="score"?0:entry.file.size;}
export function batchTransferBytes(entries) {
  return entries.reduce((total,e)=>{
    const bytes=e.file.size,parsed=e.category!=="score"&&bytes<=100*1024*1024&&DOCUMENT_FORMATS.includes(e.filename.split(".").at(-1)?.toLowerCase());
    const chunks=Math.floor(bytes/524288),tail=bytes%524288;
    return total+bytes+(parsed?chunks*(4*Math.ceil(524288/3)+11)+(tail?4*Math.ceil(tail/3)+11:0):0);
  },0);
}
// Reuse a known upload operation after an ambiguous completion, never PUT twice.
export async function uploadBatchOriginal({entry,hash,put,fetchImpl=fetch,onStage=phase=>{},onCheckpoint=uploadId=>{}}) {
  async function post(body) {
    let response;try{response=await fetchImpl("/api/admin/uploads",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});}
    catch{throw new BatchUploadError("BATCH_NETWORK_UNCONFIRMED");}
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new BatchUploadError(typeof data.code==="string"?data.code:"SERVICE_UNAVAILABLE",data.requestId);
    return data;
  }
  let uploadId=entry.uploadId;
  if(!uploadId) {
    onStage("hashing");
    const sha256=entry.category==="score"?undefined:await hash(entry.file,entry.filename);
    const ticket=await post({filename:entry.filename,bytes:entry.file.size,sha256,category:entry.category,...(entry.scoreSearch?{scoreSearch:entry.scoreSearch}:{}),...(entry.archiveOrigin?{archiveOrigin:entry.archiveOrigin}:{})});
    let target;try{target=new URL(ticket.url);}catch{throw new BatchUploadError("INVALID_UPLOAD_TARGET");}
    if(target.protocol!=="https:"||!/^[a-z0-9-]+\.cos\.[a-z0-9-]+\.myqcloud\.com$/.test(target.hostname)||
      ticket.headers?.["Content-Type"]!=="application/octet-stream"||ticket.headers?.["x-cos-forbid-overwrite"]!=="true"||typeof ticket.uploadId!=="string")throw new BatchUploadError("INVALID_UPLOAD_TARGET");
    uploadId=ticket.uploadId;onCheckpoint(uploadId);onStage("uploading");
    // Even a lost PUT response may have stored the original. Verify before retry.
    try{await put(ticket,entry.file);}catch{}
  }
  onStage("saving");
  try{const result=await post({uploadId});if(typeof result.id!=="string"||!result.id)throw new BatchUploadError("BATCH_NETWORK_UNCONFIRMED");return result;}
  catch(error){if(["UPLOAD_NOT_RECEIVED","UPLOAD_EXPIRED","COS_OBJECT_SIZE_MISMATCH","FILE_CHANGED"].includes(error.code))onCheckpoint(null);throw error;}
}
