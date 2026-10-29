import { DOCUMENT_FORMATS } from "./document-generation-state.mjs";
export async function uploadContentHash(file:File,filename:string) {
  if(file.size>100*1024*1024 || !DOCUMENT_FORMATS.includes(filename.split(".").at(-1)?.toLowerCase()||""))return undefined;
  const source=new Uint8Array(await file.arrayBuffer());
  try {return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",source)),b=>b.toString(16).padStart(2,"0")).join("");}
  finally{source.fill(0);}
}
export async function deliverForGeneration({file,version,onProgress,onReceived}:{file:File;version:string;onProgress:(percent:number)=>void;onReceived:()=>void}) {
  async function call(action:string,id?:string,body?:BodyInit,index?:number) {
    const query=new URLSearchParams({action,version,...(id?{id}:{}),...(index===undefined?{}:{index:String(index)})});
    const response=await fetch(`/document-generation?${query}`,{method:"POST",headers:{"Makers-Conversation-Id":version,
      "Content-Type":action==="start"?"application/json":"application/octet-stream"},body});
    if(!response.ok){const data=await response.json().catch(()=>({}));throw Error(data.code||`HTTP_${response.status}`);}
    return response.json();
  }
  const ticket=await call("start",undefined,"{}");
  if(ticket.complete)return;
  if(typeof ticket.id!=="string"||ticket.chunkBytes!==524288||ticket.chunks!==Math.ceil(file.size/524288))throw Error("DOCUMENT_SOURCE_MISMATCH");
  for(let index=0;index<ticket.chunks;index++) {
    await call("chunk",ticket.id,file.slice(index*ticket.chunkBytes,Math.min(file.size,(index+1)*ticket.chunkBytes)),index);
    onProgress(Math.round((index+1)*100/ticket.chunks));
  }
  onReceived();
  await call("finish",ticket.id);
}
