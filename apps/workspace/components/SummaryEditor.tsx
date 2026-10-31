"use client";
import { useEffect, useRef, useState } from "react";
import type { Resource } from "../lib/resources";
import { responseFeedback } from "../lib/file-feedback.mjs";
import ScoreSearchPanel from "./ScoreSearchPanel";
export default function SummaryEditor({resource,onSaved,onDirtyChange,onBusyChange}:{resource:Resource;onSaved?:(resource:Resource)=>void;onDirtyChange?:(dirty:boolean)=>void;onBusyChange?:(busy:boolean)=>void}) {
  const [item,setItem]=useState(resource),[editing,setEditing]=useState(false),[value,setValue]=useState(resource.summary||""),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const saving=useRef(false),input=useRef<HTMLTextAreaElement>(null);
  const [searchBusy,setSearchBusy]=useState(false);
  const dirty=editing&&value!==(item.summary||"");
  useEffect(()=>{onDirtyChange?.(dirty);},[dirty,onDirtyChange]);
  useEffect(()=>{onBusyChange?.(busy||searchBusy);},[busy,searchBusy,onBusyChange]);
  useEffect(()=>{if(editing)input.current?.focus();},[editing]);
  useEffect(()=>{
    if(!dirty&&!busy)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue="";};
    const leave=(event:MouseEvent)=>{if(!(event.target as Element).closest("a[href]"))return;if(busy||!window.confirm("摘要尚未保存，确定离开并放弃修改吗？")){event.preventDefault();event.stopPropagation();}};
    window.addEventListener("beforeunload",warn);document.addEventListener("click",leave,true);
    return()=>{window.removeEventListener("beforeunload",warn);document.removeEventListener("click",leave,true);};
  },[dirty,busy]);
  async function save() {
    if(saving.current)return;saving.current=true;setBusy(true);setError("");
    try {
      const response=await fetch(`/api/resources/${item.id}/summary`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({summary:value,revision:item.summaryRevision})});
      if(!response.ok){const feedback=await responseFeedback(response);setError(`${feedback.title}：${feedback.message}`);return;}
      const {item:updated}=await response.json();setItem(updated);setValue(updated.summary||"");setEditing(false);onSaved?.(updated);
    }catch{setError("摘要未确认保存，请保留当前输入后重试。");}
    finally{saving.current=false;setBusy(false);}
  }
  return <section className="summary-section" aria-label="文件摘要">
    <div className="summary-heading"><h4>文件描述</h4>{!editing&&<button type="button" className="text-button" disabled={busy||searchBusy} onClick={()=>{setValue(item.summary||"");setError("");setEditing(true);}}>编辑摘要</button>}</div>
    {item.summaryReviewRequired&&<p className="summary-review-note">需要人工复核：词曲作者与歌词来自联网搜索，未核对上传曲谱。</p>}
    {editing?<form className="summary-editor" onSubmit={event=>{event.preventDefault();void save();}}>
      <label>摘要内容<textarea ref={input} aria-label="摘要内容" rows={10} maxLength={24000} value={value} disabled={busy} onChange={event=>setValue(event.target.value)}/></label>
      <div className="summary-editor-footer"><span className="muted">{value.length} / 24000 字符</span><div className="actions">
        <button type="submit" className="small-button" disabled={busy}>{busy?"保存中…":"保存摘要"}</button>
        <button type="button" className="small-button" disabled={busy} onClick={()=>{if(dirty&&!window.confirm("放弃这份摘要尚未保存的修改吗？"))return;setEditing(false);setError("");}}>取消</button>
      </div></div>
    </form>:<p className="summary-content">{item.summary||"暂无摘要，可点击“编辑摘要”补充。"}</p>}
    {item.category==="score"&&!editing&&<ScoreSearchPanel resource={item} onBusyChange={setSearchBusy} onUpdated={updated=>{setItem(updated);setValue(updated.summary||"");onSaved?.(updated);}}/>}
    {error&&<p className="form-error" role="alert">{error}</p>}
  </section>;
}
