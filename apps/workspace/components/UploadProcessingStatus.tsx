"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { Resource } from "../lib/resources";
import { generationActive, generationFailure, generationMessage } from "../lib/document-generation-state.mjs";
import { deliverForGeneration, DocumentGenerationError, generationResponseError } from "../lib/document-generation-client";

type Generation = NonNullable<Resource["generation"]>;
export default function UploadProcessingStatus({resourceId,version,generation,autoStartFile,showChannelProbe=false,onResourceChanged,onTransferChange}:{
  resourceId:string;version?:string;generation?:Generation;autoStartFile?:File|null;showChannelProbe?:boolean;onResourceChanged?:(item:Resource)=>void;onTransferChange?:(transferring:boolean)=>void;
}) {
  const [job,setJob]=useState<Generation>(generation||{state:"not_started"});
  const [file,setFile]=useState<File|null>(null),[busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[handedOff,setHandedOff]=useState(false),[problem,setProblem]=useState("");
  const [failureInfo,setFailureInfo]=useState<DocumentGenerationError|null>(null);
  const started=useRef<string|null>(null),running=useRef(false),alive=useRef(true),changed=useRef(onResourceChanged);
  const scoreSearch=generation?.method==="score-search"||job.method==="score-search";
  changed.current=onResourceChanged;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  useEffect(()=>{if(generation)setJob(generation);},[generation]);
  useEffect(()=>{onTransferChange?.(busy&&!handedOff);},[busy,handedOff,onTransferChange]);
  useEffect(()=>{
    if(!busy||handedOff)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue="";};
    const leave=(event:MouseEvent)=>{const target=(event.target as Element).closest("a[href]");
      if(target&&!window.confirm("文件尚未完整交付解析，离开会中断自动整理。原件已保存，之后可重新选择原件重试。确定离开吗？")){event.preventDefault();event.stopPropagation();}};
    window.addEventListener("beforeunload",warn);document.addEventListener("click",leave,true);
    return()=>{window.removeEventListener("beforeunload",warn);document.removeEventListener("click",leave,true);};
  },[busy,handedOff]);
  async function refresh() {
    const response=await fetch(`/api/resources/${resourceId}/generation`,{cache:"no-store"});
    if(!response.ok)throw await generationResponseError(response,"status");
    const {item}=await response.json();
    if(alive.current){setJob(item.generation||{state:"not_started"});changed.current?.(item);if(item.generation?.state==="complete"){setProblem("");setFailureInfo(null);}}
    return item as Resource;
  }
  useEffect(()=>{
    if(!generationActive(job.state))return;
    let stopped=false,timer:ReturnType<typeof setTimeout>;
    async function poll(){try{const item=await refresh();if(!stopped&&generationActive(item.generation?.state))timer=setTimeout(poll,3000);}
      catch(error){if(!stopped){setProblem("DOCUMENT_STATUS_UNAVAILABLE");setFailureInfo(error instanceof DocumentGenerationError?error:new DocumentGenerationError("DOCUMENT_STATUS_UNAVAILABLE","status"));timer=setTimeout(poll,10000);}}}
    timer=setTimeout(poll,1500);
    return()=>{stopped=true;clearTimeout(timer);};
  },[job.state,resourceId,version]);
  async function start(source?:File) {
    if(!version||running.current)return;
    running.current=true;setBusy(true);setHandedOff(scoreSearch);setProgress(0);setProblem("");setFailureInfo(null);setJob(scoreSearch?{state:"searching",method:"score-search"}:{state:"receiving"});
    try {
      await deliverForGeneration({file:source,version,onProgress:value=>{if(alive.current)setProgress(value);},
        onReceived:()=>{if(alive.current){setHandedOff(true);setJob(scoreSearch?{state:"searching",method:"score-search"}:{state:"parsing"});}}});
      await refresh();
    } catch(error) {
      let item:Resource|undefined;try{item=await refresh();}catch{}
      if(alive.current&&item?.generation?.state!=="complete"){
        setProblem((error as Error).message);
        if(error instanceof DocumentGenerationError){
          setFailureInfo(error);
          if(error.stage==="finish")setJob(previous=>({...previous,state:"failed"}));
        }
      }
    } finally {running.current=false;if(alive.current)setBusy(false);}
  }
  useEffect(()=>{
    if(autoStartFile&&version&&job.state==="waiting_file"&&started.current!==version){started.current=version;void start(autoStartFile);}
  },[autoStartFile,version,job.state]);
  const active=generationActive(job.state),complete=job.state==="complete";
  const received=handedOff||["parsing","generating","saving","complete"].includes(job.state);
  const parsed=["generating","saving","complete"].includes(job.state)||job.sections!==undefined;
  const retryable=!!version&&!busy&&(!active||job.state==="receiving")&&!["complete","unsupported"].includes(job.state);
  const code=problem||job.code;
  const connectionFailed=!!problem&&!active&&!complete;
  return <section className="processing-status" aria-label="文件处理状态">
    <h4>文件处理状态</h4>
    <ol>
      <li><span>原件保存</span><strong>已完成</strong></li>
      <li><span>{scoreSearch?"联网查找词曲与歌词":"内容解析"}</span><span>{scoreSearch?(complete?({"needs-identity":"需补充作品线索","sources-only":"歌词正文待补充",partial:"部分歌词，需复核"} as Record<string,string>)[job.scoreOutcome||""]||"已找到来源，需复核":job.state==="searching"?"进行中":"尚未完成"):parsed?"已完成":job.state==="parsing"?"进行中":job.state==="receiving"?`交付文件 ${progress}%`:job.state==="failed"?"未完成":"尚未启动"}</span></li>
      <li><span>摘要与关键词</span><span>{complete?"已保存":job.state==="generating"?"生成中":job.state==="saving"?"保存中":job.state==="failed"?"失败":"尚未生成"}</span></li>
    </ol>
    <p role="status" aria-live="polite">{connectionFailed&&job.state==="waiting_file"?"自动整理未能启动，原件已保存。":generationMessage(job)}</p>
    {!version&&<p>历史上传未登记解析任务，需重新上传原件以启用自动整理。</p>}
    {(received||scoreSearch)&&active&&<p>{scoreSearch?"正在后台联网整理，无需再次交付原件。":"文件已交付后台。"}刷新资料页可查看已生成的摘要和关键词。</p>}
    {scoreSearch&&complete&&<p className="summary-review-note">需要人工复核：联网结果未核对上传曲谱，可在资料详情中修改摘要。</p>}
    {code&&<div className="processing-error"><p className="form-error" role="alert">{generationFailure(code)}</p>
      <details><summary>查看问题详情</summary><p>问题代码：{code}</p>{failureInfo?.stage&&<p>失败步骤：{({start:"创建整理任务",chunk:"交付原件",finish:"后台处理",status:"查询状态"} as Record<string,string>)[failureInfo.stage]||"处理文件"}</p>}
        {failureInfo?.requestId&&<p>问题编号：{failureInfo.requestId}</p>}</details></div>}
    {job.readingIssues?.length? <details><summary>阅读时发现 {job.readingIssues.length} 个待核对问题</summary><ul>{job.readingIssues.map((issue,index)=><li key={index}>{issue}</li>)}</ul></details>:null}
    {retryable&&scoreSearch&&<button type="button" className="small-button" onClick={()=>void start()}>重新联网整理</button>}
    {retryable&&!scoreSearch&&<div className="generation-retry"><label>选择原件以重试<input type="file" accept=".pdf,.docx,.doc,.xlsx,.txt,.md" onChange={event=>setFile(event.target.files?.[0]||null)}/></label>
      <button type="button" className="small-button" disabled={!file} onClick={()=>{if(file)void start(file);}}>重新解析并生成</button></div>}
    {active&&<button type="button" className="small-button" onClick={()=>void refresh().catch(error=>{setProblem("DOCUMENT_STATUS_UNAVAILABLE");setFailureInfo(error instanceof DocumentGenerationError?error:new DocumentGenerationError("DOCUMENT_STATUS_UNAVAILABLE","status"));})}>刷新处理状态</button>}
    {showChannelProbe&&<Link href="/admin/agent-channel">独立解析验证 →</Link>}
  </section>;
}
