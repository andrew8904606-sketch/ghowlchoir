"use client";
import {useRef,useState} from "react";
import type {Resource} from "../lib/resources";
import {deliverForGeneration} from "../lib/document-generation-client";
import {fileFeedback} from "../lib/file-feedback.mjs";
const labels={lyrics:"已找到歌词来源",partial:"已找到部分歌词", "sources-only":"已找到作品资料，歌词待补充","needs-identity":"需要区分作品或补充线索"};
export default function ScoreSearchPanel({resource,onUpdated,onBusyChange}:{resource:Resource;onUpdated:(item:Resource)=>void;onBusyChange?:(busy:boolean)=>void}) {
  const result=resource.scoreSearchResult;
  const [open,setOpen]=useState(false),[title,setTitle]=useState(result?.work?.title||resource.scoreSearch?.originalTitle||""),
    [author,setAuthor]=useState(resource.scoreSearch?.authorHint||[result?.work?.composer,result?.work?.lyricist].filter(Boolean).join("；")),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const running=useRef(false),titleInput=useRef<HTMLInputElement>(null);
  const [notice,setNotice]=useState("");
  const [originalConfirmed,setOriginalConfirmed]=useState(!!result?.work?.title||!!resource.scoreSearch?.originalTitle);
  const sources=result?.sources||[];
  async function search(event:React.FormEvent) {
    event.preventDefault();if(running.current||!resource.documentVersion)return;
    running.current=true;setBusy(true);onBusyChange?.(true);setError("");setNotice("");
    try {
      const outcome=await deliverForGeneration({version:resource.documentVersion,retryScoreSearch:true,
        scoreSearch:title.trim()&&originalConfirmed?{originalTitle:title.trim(),authorHint:author.trim(),confirmed:true}:null,
        scoreSearchHint:originalConfirmed&&title.trim()?"":`${title.trim()} ${author.trim()}`.trim(),onProgress:()=>{},onReceived:()=>{}});
      const response=await fetch(`/api/resources/${resource.id}/generation`,{cache:"no-store"});
      if(!response.ok)throw Error("refresh");
      const {item}=await response.json();onUpdated(item);
      if(item.scoreSearchResult?.work?.title){
        setTitle(item.scoreSearchResult.work.title);
        setAuthor([item.scoreSearchResult.work.composer,item.scoreSearchResult.work.lyricist].filter(Boolean).join("；"));
        setOriginalConfirmed(true);
      }
      setNotice(outcome?.retainedPrevious?"本轮没有找到可核验的新增歌词，已保留此前结果。":"检索结果已更新；如手动修改过摘要，手动内容已保留。");
    }catch(error){
      const code=(error as {code?:string}).code;
      setError(code?fileFeedback(code).message:"暂未确认检索结果。原有摘要仍保留；可稍后刷新查看，再决定是否重试。");
    }finally{running.current=false;setBusy(false);onBusyChange?.(false);}
  }
  return <section className="score-search-panel" aria-label="曲谱检索来源">
    <div className="summary-heading"><h4>{result?labels[result.status]:"曲谱来源"}</h4>
      {resource.documentVersion&&<button className="text-button" type="button" disabled={busy} onClick={()=>setOpen(!open)}>{open?"收起检索设置":"补充线索并重新检索"}</button>}
    </div>
    {sources.length>0?<ul className="score-source-list">{sources.map(source=><li key={source.url}>
      <span className="score-source-kind">{source.kind==="lyrics"?"歌词来源":source.kind==="candidate"?"候选作品":"作品资料"}</span>
      {/^https?:\/\//.test(source.url)&&<a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a>}
    </li>)}</ul>:<p className="muted">{result?"本轮没有可展示的证据网页，请补充原文曲名或作者后继续检索。":"旧版结果未保留来源，重新检索后可查看出处。"}</p>}
    {!!result?.candidates?.length&&<div className="score-candidates"><p>候选作品：请对照曲谱封面选择，选择后仍需点击开始检索。</p>{result.candidates.map((candidate,index)=><button key={index} className="small-button" type="button" disabled={busy} onClick={()=>{
      setTitle(candidate.title);setAuthor([candidate.composer,candidate.lyricist].filter(Boolean).join("；"));setOriginalConfirmed(true);setOpen(true);setTimeout(()=>titleInput.current?.focus(),0);
    }}>{candidate.title}{candidate.composer?` · ${candidate.composer}`:""}</button>)}</div>}
    {!!resource.generation?.readingIssues?.length&&<details><summary>待核对与缺失说明</summary><ul>{resource.generation.readingIssues.map((issue,index)=><li key={index}>{issue}</li>)}</ul></details>}
    {open&&<form className="score-research-form" onSubmit={event=>void search(event)}>
      <p className="muted">无需重新上传。外文作品请优先填写谱面原名及原文作者；留空时重新按文件名查证。新搜索失败时保留已有结果，手动修改过的摘要始终保留。</p>
      <label>检索曲名（选填）<input ref={titleInput} aria-label="重新检索曲名" value={title} maxLength={200} disabled={busy} onChange={event=>{setTitle(event.target.value);setOriginalConfirmed(false);}} placeholder="原文曲名，或已知的中文译名"/></label>
      <label>作者线索（选填）<input aria-label="重新检索作者" value={author} maxLength={300} disabled={busy} onChange={event=>setAuthor(event.target.value)} placeholder="作曲、作词或编曲者，原文写法更准确"/></label>
      {title.trim()&&<label className="score-research-confirm"><input type="checkbox" checked={originalConfirmed} disabled={busy} onChange={event=>setOriginalConfirmed(event.target.checked)}/>这是曲谱上的原文曲名，直接检索歌词</label>}
      <button className="small-button" disabled={busy} type="submit">{busy?"正在查证来源并检索歌词…":"开始检索"}</button>
    </form>}
    {error&&<p className="form-error" role="alert">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
  </section>;
}
