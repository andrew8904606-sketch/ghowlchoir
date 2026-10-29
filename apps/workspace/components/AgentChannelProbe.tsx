"use client";
import { useEffect, useState } from "react";
import Link from "next/link";

type Ticket={id:string;conversation:string;filename:string;chunks:number;chunkBytes:number;expiresAt:number};
type Receipt={id:string;state:string;bytes?:number;sections?:number;tables?:number;format?:string;code?:string;sha256?:string};
const savedKey="choir-document-channel-probe";
export default function AgentChannelProbe(){
  const [file,setFile]=useState<File|null>(null),[ticket,setTicket]=useState<Ticket|null>(null);
  const [progress,setProgress]=useState(0),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
  const [receipt,setReceipt]=useState<Receipt|null>(null);
  useEffect(()=>{try{const saved=JSON.parse(localStorage.getItem(savedKey)||"null");if(saved?.id&&saved?.conversation&&saved.expiresAt>Date.now())setTicket(saved);else localStorage.removeItem(savedKey);}catch{}},[]);
  async function call(action:string,current:Ticket,body?:BodyInit,index?:number){
    const query=new URLSearchParams({action,id:current.id,...(index===undefined?{}:{index:String(index)})});
    const response=await fetch(`/document-channel?${query}`,{method:"POST",headers:{"Makers-Conversation-Id":current.conversation,...(body?{"Content-Type":"application/octet-stream"}:{})},body});
    if(!response.ok){const data=await response.json().catch(()=>({}));throw Error(data.code||`HTTP_${response.status}`);}
    return response.status===204?null:response.json();
  }
  async function check(){
    if(!ticket)return;
    try{const result=await call("status",ticket);setReceipt(result);setNotice(result.state==="complete"?"文件已接收并解析完成。":`当前进度：${({receiving:"接收中",parsing:"解析中",parsed:"已解析，正在完成后续验证",failed:"失败"} as Record<string,string>)[result.state]||result.state}`);}
    catch(error){setNotice(`暂时查不到这次结果：${(error as Error).message}。请保留错误码，任务可能已被回收。`);}
  }
  async function start(){
    if(!file||busy)return;setBusy(true);setNotice("");setReceipt(null);setProgress(0);
    let current:Ticket|null=null;
    try{
      const conversation=crypto.randomUUID();
      const response=await fetch("/document-channel?action=start",{method:"POST",headers:{"Content-Type":"application/json","Makers-Conversation-Id":conversation},body:JSON.stringify({filename:file.name,bytes:file.size})});
      if(!response.ok){const data=await response.json().catch(()=>({}));throw Error(data.code||`HTTP_${response.status}`);}
      current={...await response.json(),conversation,filename:file.name};
      if(!current||current.chunkBytes!==524288||!Number.isSafeInteger(current.chunks))throw Error("INVALID_CHANNEL_REPLY");
      setTicket(current);localStorage.setItem(savedKey,JSON.stringify(current));
      for(let i=0;i<current.chunks;i++){
        await call("chunk",current,file.slice(i*current.chunkBytes,Math.min(file.size,(i+1)*current.chunkBytes)),i);
        setProgress(Math.round((i+1)*100/current.chunks));
      }
      setNotice("原件已完整交付，正在解析。后台会额外等待15秒供断开验证；关闭后可重新打开此页并核对结果。");
      const result=await call("finish",current);setReceipt(result);setNotice("文件已接收并解析完成。");
    }catch(error){setNotice(`本次未确认完成：${(error as Error).message}。请勿据此认为文件已成功解析。`);}
    finally{setBusy(false);}
  }
  async function clear(){if(!ticket||busy)return;try{await call("delete",ticket);localStorage.removeItem(savedKey);setTicket(null);setReceipt(null);setNotice("验证记录已清理。");}catch(error){setNotice(`清理未完成：${(error as Error).message}`);}}
  return <section className="admin-form document-detail">
    <Link href="/admin/resources">← 返回上传页</Link><h1>文件解析接入验证</h1>
    <p>本页仅验证接收和解析，不保存原件、不写入正式资料库，也不调用付费模型。</p>
    <label>选择测试文件<input type="file" accept=".pdf,.docx,.doc,.xlsx,.txt,.md" disabled={busy} onChange={event=>setFile(event.target.files?.[0]||null)}/></label>
    <p>先选择一份小文件，再选择超过6 MB的文字型PDF。每份文件会分段交付，途中请保持本页打开。</p>
    <button type="button" className="button primary" disabled={!file||busy} onClick={()=>void start()}>{busy?`正在验证 ${progress}%` : "开始验证"}</button>
    {notice&&<p role="status">{notice}</p>}
    {ticket&&<div className="actions"><button type="button" className="small-button" onClick={()=>void check()}>核对后台结果</button><button type="button" className="small-button" disabled={busy} onClick={()=>void clear()}>清理验证记录</button></div>}
    {receipt?.state==="complete"&&<p>已解析 {receipt.sections} 个片段、{receipt.tables} 张表格，接收 {receipt.bytes} 字节。</p>}
  </section>;
}
