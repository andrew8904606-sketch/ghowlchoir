import { DOCUMENT_FORMATS } from "./document-generation-state.mjs";
export class DocumentGenerationError extends Error {
  constructor(public code:string,public stage:string,public requestId?:string,public httpStatus?:number){super(code);}
}
export async function generationResponseError(response:Response,stage:string) {
  const data=await response.json().catch(()=>({}));
  return new DocumentGenerationError(typeof data.code==="string"&&/^[A-Z][A-Z0-9_]{0,79}$/.test(data.code)?data.code:`HTTP_${response.status}`,stage,
    typeof data.requestId==="string"&&/^[a-f0-9-]{36}$/.test(data.requestId)?data.requestId:undefined,response.status);
}
export async function encodeDocumentChunk(blob:Blob) {
  const bytes=new Uint8Array(await blob.arrayBuffer());let text="";
  for(let offset=0;offset<bytes.length;offset+=32768)text+=String.fromCharCode(...bytes.subarray(offset,offset+32768));
  bytes.fill(0);return JSON.stringify({data:btoa(text)});
}
export async function uploadContentHash(file:File,filename:string) {
  if(file.size>100*1024*1024 || !DOCUMENT_FORMATS.includes(filename.split(".").at(-1)?.toLowerCase()||""))return undefined;
  const source=new Uint8Array(await file.arrayBuffer());
  try {return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",source)),b=>b.toString(16).padStart(2,"0")).join("");}
  finally{source.fill(0);}
}
export async function deliverForGeneration({file,version,onProgress,onReceived,retryScoreSearch=false,scoreSearch,scoreSearchHint}:{file?:File;version:string;onProgress:(percent:number)=>void;onReceived:()=>void;retryScoreSearch?:boolean;scoreSearch?:{originalTitle:string;authorHint:string;confirmed:true}|null;scoreSearchHint?:string}) {
  async function call(action:string,id?:string,body?:BodyInit,index?:number) {
    const query=new URLSearchParams({action,version,...(id?{id}:{}),...(index===undefined?{}:{index:String(index)})});
    let response;
    try {response=await fetch(`/document-generation?${query}`,{method:"POST",headers:{"Makers-Conversation-Id":version,
      "Content-Type":"application/json"},body});}
    catch{throw new DocumentGenerationError("DOCUMENT_CHANNEL_NETWORK",action);}
    if(!response.ok)throw await generationResponseError(response,action);
    return response.json();
  }
  const ticket=await call("start",undefined,JSON.stringify(retryScoreSearch?{retryScoreSearch:true,scoreSearch:scoreSearch||null,scoreSearchHint}:{}));
  if(ticket.complete)return;
  if(ticket.method==="score-search") {onReceived();return await call("finish",ticket.id);}
  if(!file||typeof ticket.id!=="string"||ticket.chunkBytes!==524288||ticket.chunks!==Math.ceil(file.size/524288))throw Error("DOCUMENT_SOURCE_MISMATCH");
  for(let index=0;index<ticket.chunks;index++) {
    await call("chunk",ticket.id,await encodeDocumentChunk(file.slice(index*ticket.chunkBytes,Math.min(file.size,(index+1)*ticket.chunkBytes))),index);
    onProgress(Math.round((index+1)*100/ticket.chunks));
  }
  onReceived();
  await call("finish",ticket.id);
}
