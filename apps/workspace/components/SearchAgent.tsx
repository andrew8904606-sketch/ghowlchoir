"use client";
import { useEffect, useRef, useState } from "react";
import DownloadButton from "./DownloadButton";

type Item = { id: string; filename: string; quote: string; reason: string; tentative: boolean; sources: {url: string; title: string}[] };
type Result = { type: "result"; status: string; code?: string; question?: string; resumeId?: string; items: Item[]; missing: string[] };
const messages: Record<string,string> = {
  SEARCH_AGENT_TIMEOUT:"搜索超时，请缩小范围后再试。",
  SEARCH_AGENT_MODEL_FAILED:"智能搜索暂时无法分析线索，请稍后重试。",
  SEARCH_AGENT_UNAVAILABLE:"智能搜索暂时不可用，你仍可使用普通搜索。",
};

export default function SearchAgent() {
  const [open,setOpen]=useState(false), [query,setQuery]=useState(""), [allowWeb,setAllowWeb]=useState(false);
  const [phase,setPhase]=useState(""), [result,setResult]=useState<Result|null>(null), [error,setError]=useState("");
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>pending.current?.abort(),[]);
  function stop() {
    pending.current?.abort();
    pending.current=null;
    setPhase("");
  }
  async function search() {
    if(!query.trim()||pending.current) return;
    const resumeId=result?.resumeId;
    if(!resumeId) setResult(null);
    const controller=new AbortController();
    pending.current=controller;
    setPhase("正在开始搜索");
    setError("");
    try {
      const response=await fetch("/api/search-agent",{
        method:"POST",signal:controller.signal,headers:{"Content-Type":"application/json"},
        body:JSON.stringify({query,allowWeb,resumeId}),
      });
      if(!response.ok) {
        const body=await response.json().catch(()=>null);
        throw new Error(body?.message || "搜索请求失败，请稍后重试。");
      }
      if(!response.body) throw new Error("未收到搜索结果。");
      const reader=response.body.getReader(), decoder=new TextDecoder();
      let buffer="", finished=false;
      try {
        while(true) {
          const {done,value}=await reader.read();
          buffer+=decoder.decode(value,{stream:!done});
          const lines=buffer.split("\n");buffer=lines.pop()??"";
          for(const line of lines) {
            if(!line || pending.current!==controller) continue;
            const event=JSON.parse(line);
            if(event.type==="progress") setPhase(event.phase);
            if(event.type==="result") {
              finished=true;
              if(event.status==="failed") setError(messages[event.code] || messages.SEARCH_AGENT_UNAVAILABLE);
              else {setResult(event); if(event.status==="needs_input") setQuery("");}
            }
          }
          if(done) break;
        }
      } finally {reader.releaseLock();}
      if(!finished) throw new Error("连接中断，未收到最终结果。");
    } catch(e) {
      if(!controller.signal.aborted && pending.current===controller)
        setError(e instanceof Error ? e.message : messages.SEARCH_AGENT_UNAVAILABLE);
    } finally {
      if(pending.current===controller) {pending.current=null;setPhase("");}
    }
  }
  return <section className="search-agent">
    <button className="small-button" type="button" aria-expanded={open} onClick={()=>{
      if(open) stop();setOpen(!open);
    }}>智能搜索</button>
    {open && <div className="search-agent-panel">
      <form onSubmit={event=>{event.preventDefault();void search();}}>
        <label htmlFor="search-agent-query">{result?.question ?? "描述你想找的资料"}</label>
        <textarea id="search-agent-query" maxLength={1500} value={query} disabled={Boolean(phase)}
          onChange={event=>setQuery(event.target.value)} placeholder="例如：下雨临时改到室内那次，帮我找设备布置图。"/>
        <label className="search-agent-web">
          <input type="checkbox" checked={allowWeb} disabled={Boolean(phase)} onChange={event=>setAllowWeb(event.target.checked)}/>
          允许联网查找公开线索（会向搜索服务发送相关查询词）
        </label>
        <div className="search-agent-actions">
          <button className="button primary" disabled={!query.trim()||Boolean(phase)}>{result?.resumeId?"补充并继续":"开始查找"}</button>
          {phase && <button type="button" className="small-button" onClick={()=>{stop();setError("已停止等待搜索。");}}>停止</button>}
          {result && <button type="button" className="small-button" onClick={()=>{stop();setResult(null);setQuery("");setError("");}}>新搜索</button>}
        </div>
      </form>
      <p role="status">{phase|| (result?.status==="no_matches"?"本次未找到匹配资料。":result?.status==="partial"?"仅找到部分结果，或部分条件尚未确认。":"")}</p>
      {error && <p role="alert">{error}</p>}
      {result?.items.map(item=><article key={item.id}>
        <strong>{item.filename}{item.tentative?"（待确认）":""}</strong>
        <p>{item.reason}</p><p>索引依据：{item.quote}</p>
        {item.sources.length>0 && <ul>{item.sources.map((source,i)=><li key={i}><a href={source.url} target="_blank" rel="noreferrer">{source.title||"公开来源"}</a></li>)}</ul>}
        <DownloadButton id={item.id} filename={item.filename}/>
      </article>)}
      {result && result.missing.length>0 && <ul>{result.missing.map((value,i)=><li key={i}>{value}</li>)}</ul>}
    </div>}
  </section>;
}
