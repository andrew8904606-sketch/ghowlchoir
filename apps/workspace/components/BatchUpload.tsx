"use client";
import { useEffect, useRef, useState } from "react";
import type { Resource } from "../lib/resources";
import { batchLimits, batchTransferBytes, generationSourceBytes, BATCH_MIN_START_INTERVAL, BATCH_MAX_CONCURRENCY, uploadBatchOriginal } from "../lib/batch-upload.mjs";
import { uploadContentHash, deliverForGeneration, generationResponseError } from "../lib/document-generation-client";
import { generationActive, generationFailure } from "../lib/document-generation-state.mjs";
import { fileFeedback } from "../lib/file-feedback.mjs";
import { validFilename } from "../lib/library-search.mjs";
import { materializeBatchFile } from "../lib/archive-upload.mjs";
export type BatchSource={name:string;size:number;load?:()=>Promise<File>;archiveOrigin?:{archive:string;path:string};blockedReason?:string};
type Phase="waiting"|"extracting"|"hashing"|"uploading"|"saving"|"queued"|"delivering"|"generating"|"complete"|"saved"|"failed"|"uncertain";
type Receipt={id:string;documentVersion?:string;generation?:Resource["generation"];cleanupPending?:boolean};
type Entry={id:number;file:BatchSource;filename:string;category:"archive"|"score";originalTitle:string;authorHint:string;confirmed:boolean;phase:Phase;progress:number;message:string;uploadId?:string|null;saved?:Receipt};
const activePhases:Phase[]=["extracting","hashing","uploading","saving","delivering","generating"];
const names:Record<Phase,string>={waiting:"等待上传",extracting:"展开文件",hashing:"准备上传",uploading:"上传原件",saving:"核对保存",queued:"等待整理",delivering:"交付解析内容",generating:"后台整理",complete:"已完成",saved:"原件已保存",failed:"需要处理",uncertain:"后台状态待确认"};
const mb=(bytes:number)=>bytes<1024?`${bytes} B`:bytes<1024*1024?(bytes/1024).toFixed(1)+" KB":(bytes/1024/1024).toFixed(1)+" MB";
export default function BatchUpload({files,onClose}:{files:BatchSource[];onClose:()=>void}) {
  const [rows,setRows]=useState<Entry[]>(()=>files.map((file,id)=>({id,file,filename:file.name,category:"archive",originalTitle:"",authorHint:"",confirmed:false,phase:file.blockedReason?"failed":"waiting",progress:0,message:file.blockedReason||""})));
  const entries=useRef(rows),alive=useRef(true),paused=useRef(false),running=useRef(false),wakeups=useRef<(()=>void)[]>([]);
  const [busy,setBusy]=useState(false),[pauseRequested,setPauseRequested]=useState(false),[notice,setNotice]=useState("");
  const [limits,setLimits]=useState(batchLimits()),[concurrency,setConcurrency]=useState(batchLimits().generationConcurrency),[policyReady,setPolicyReady]=useState(false);
  const [checking,setChecking]=useState(false),sourceInFlight=useRef(0);
  const lastUploadStart=useRef(0),lastGenerationStart=useRef(0);
  function wake(){for(const notify of wakeups.current.splice(0))notify();}
  function update(id:number,patch:Partial<Entry>){entries.current=entries.current.map(row=>row.id===id?{...row,...patch}:row);if(alive.current)setRows(entries.current);wake();}
  function wait(){return new Promise<void>(resolve=>wakeups.current.push(resolve));}
  useEffect(()=>{alive.current=true;let cancelled=false;
    fetch("/api/admin/batch-policy",{cache:"no-store"}).then(async response=>{if(!response.ok)throw Error();const policy=await response.json();
      if(!Number.isInteger(policy.generationConcurrency)||policy.generationConcurrency<1||policy.generationConcurrency>BATCH_MAX_CONCURRENCY||policy.sourceBytes!==100*1024*1024)throw Error();
      if(!cancelled){setLimits(policy);setConcurrency(policy.generationConcurrency);setPolicyReady(true);}
    }).catch(()=>{if(!cancelled)setNotice("暂时无法取得批量处理配置，请刷新后重试；尚未开始上传。");});
    return()=>{cancelled=true;alive.current=false;paused.current=true;wake();};
  },[]);
  const pending=rows.some(r=>["waiting","queued","uncertain",...activePhases].includes(r.phase));
  useEffect(()=>{
    if(!pending)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue="";};
    const leave=(event:MouseEvent)=>{if((event.target as Element).closest("a[href]")&&!window.confirm("离开会丢失尚未交付的批量任务；已保存原件会保留。确定离开吗？")){event.preventDefault();event.stopPropagation();}};
    window.addEventListener("beforeunload",warn);document.addEventListener("click",leave,true);
    return()=>{window.removeEventListener("beforeunload",warn);document.removeEventListener("click",leave,true);};
  },[pending]);
  function stop(message:string){paused.current=true;setPauseRequested(true);setNotice(message);wake();}
  function inputError(row:Entry){return row.file.blockedReason||(!validFilename(row.filename)||!row.file.size?"请核对文件名称和大小。":row.category==="score"&&row.originalTitle.trim()&&!row.confirmed?"请核对原文曲名并勾选确认。":"");}
  function errorText(error:unknown){const code=(error as Error).message;return /^DOCUMENT_/.test(code)?generationFailure(code):(()=>{const feedback=fileFeedback(code);return feedback.title+"："+feedback.message;})();}
  function put(ticket:{url:string;headers:Record<string,string>},file:File,id:number){return new Promise<void>((resolve,reject)=>{
    const xhr=new XMLHttpRequest();xhr.open("PUT",ticket.url);xhr.withCredentials=false;
    for(const [key,value] of Object.entries(ticket.headers))xhr.setRequestHeader(key,value);
    xhr.upload.onprogress=event=>{if(event.lengthComputable)update(id,{progress:Math.round(event.loaded*100/event.total)});};
    xhr.onload=()=>xhr.status>=200&&xhr.status<300?resolve():reject(Error("PUT_UNCONFIRMED"));xhr.onerror=()=>reject(Error("PUT_UNCONFIRMED"));xhr.onabort=xhr.onerror;xhr.send(file);
  });}
  async function status(row:Entry){const response=await fetch(`/api/resources/${row.saved!.id}/generation`,{cache:"no-store"});if(!response.ok)throw await generationResponseError(response,"status");return (await response.json()).item as Resource;}
  async function uploadLoop(){while(alive.current&&!paused.current){
    const row=entries.current.find(r=>r.phase==="waiting");if(!row)return;
    const delay=Math.max(0,lastUploadStart.current+BATCH_MIN_START_INTERVAL-Date.now());if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
    if(paused.current||!alive.current)return;lastUploadStart.current=Date.now();
    try {
      if(row.file.load&&!row.uploadId)update(row.id,{phase:"extracting",message:""});
      const original=row.uploadId?row.file:await materializeBatchFile(row.file);
      if(!alive.current||paused.current){update(row.id,{phase:"waiting"});return;}
      const saved=await uploadBatchOriginal({entry:{...row,file:original,archiveOrigin:row.file.archiveOrigin,scoreSearch:row.category==="score"&&row.originalTitle.trim()?{originalTitle:row.originalTitle.trim(),authorHint:row.authorHint.trim(),confirmed:true}:null},
        hash:uploadContentHash,put:(ticket:{url:string;headers:Record<string,string>},file:File)=>put(ticket,file,row.id),
        onStage:(phase:Phase)=>update(row.id,{phase,message:"",progress:0}),onCheckpoint:(uploadId:string|null)=>update(row.id,{uploadId})}) as Receipt;
      const ready=saved.documentVersion&&saved.generation?.state==="waiting_file";
      update(row.id,{saved,phase:ready?"queued":saved.generation?.state==="complete"?"complete":"saved",message:saved.cleanupPending?"原件已保存，旧对象清理尚未完成，请联系管理员核实。":ready?"":saved.generation?.code?generationFailure(saved.generation.code):"这种文件本次不自动整理，可在详情中手动填写摘要。",progress:100});
    }catch(error){update(row.id,{phase:"failed",message:errorText(error)});const code=(error as Error).message;if(["RATE_LIMIT","LOGIN_REQUIRED","OFFICER_REQUIRED","SESSION_IDLE","SERVICE_UNAVAILABLE","BATCH_NETWORK_UNCONFIRMED","COS_UNAVAILABLE","COS_TIMEOUT"].includes(code))stop("服务暂不可用、请求受限或登录失效，已暂停后续任务。请核对后再继续。");}
  }}
  async function generateLoop(uploadDone:()=>boolean){while(alive.current&&!paused.current){
    const row=entries.current.find(r=>r.phase==="queued"&&sourceInFlight.current+generationSourceBytes(r)<=limits.sourceBytes);
    if(!row){if(uploadDone()&&!entries.current.some(r=>r.phase==="queued"))return;await wait();continue;}
    const weight=generationSourceBytes(row);sourceInFlight.current+=weight;update(row.id,{phase:"delivering",progress:0,message:""});
    try {
      // Smooth new Agent starts independently from the number of active jobs.
      const startAt=Math.max(Date.now(),lastGenerationStart.current+BATCH_MIN_START_INTERVAL);lastGenerationStart.current=startAt;
      if(startAt>Date.now())await new Promise(resolve=>setTimeout(resolve,startAt-Date.now()));
      if(paused.current||!alive.current){update(row.id,{phase:"queued"});return;}
      const original=row.category==="score"?undefined:await materializeBatchFile(row.file);
      if(!alive.current||paused.current){update(row.id,{phase:"queued"});return;}
      await deliverForGeneration({file:original,version:row.saved!.documentVersion!,onProgress:progress=>update(row.id,{progress}),onReceived:()=>update(row.id,{phase:"generating"})});
      update(row.id,{phase:"complete",progress:100,message:row.category==="score"?"联网结果需要人工复核，可在摘要中修改。":"摘要与关键词已保存。"});
    }catch(error){
      try {const item=await status(row);if(item.generation?.state==="complete"){update(row.id,{phase:"complete",message:"结果已保存。"});continue;}
        if(generationActive(item.generation?.state)){update(row.id,{phase:"uncertain",message:"后台可能仍在处理，先核对结果再继续，避免重复调用。"});stop("有任务的后台状态待确认，已暂停派发新任务。");continue;}
        update(row.id,{phase:"failed",message:errorText(error)});
      }catch{update(row.id,{phase:"uncertain",message:"原件已保存，暂时无法确认后台结果。"});stop("有任务的后台状态待确认，已暂停派发新任务。");}
      if(["DOCUMENT_MODEL_RATE_LIMIT","RATE_LIMIT","DOCUMENT_CHANNEL_BUSY","SERVICE_UNAVAILABLE","DOCUMENT_MODEL_UNAVAILABLE","DOCUMENT_MODEL_AUTH","SCORE_SEARCH_RATE_LIMIT","SCORE_SEARCH_AUTH","SCORE_SEARCH_UNAVAILABLE"].includes((error as Error).message))stop("模型、搜索或解析服务暂不可用，已暂停后续任务。请核对后继续，不要重复上传原件。");
    }finally{sourceInFlight.current-=weight;wake();}
  }}
  async function run(){
    if(running.current||checking||!policyReady)return;
    const invalid=entries.current.find(r=>r.phase==="waiting"&&inputError(r));if(invalid){setNotice(`${invalid.filename}：${inputError(invalid)}`);return;}
    if(entries.current.some(r=>r.phase==="uncertain")){
      setChecking(true);try{for(const row of entries.current.filter(r=>r.phase==="uncertain")){const item=await status(row);if(generationActive(item.generation?.state)){setNotice("后台仍有未结束任务，请稍后再次核对。");return;}update(row.id,{phase:item.generation?.state==="complete"?"complete":"failed",message:item.generation?.state==="complete"?"结果已保存。":"原件已保存，整理未完成，可重试摘要。"});}}
      catch{setNotice("暂时无法核对后台状态，请稍后重试。");return;}finally{setChecking(false);}
    }
    running.current=true;paused.current=false;setBusy(true);setPauseRequested(false);setNotice("");let uploadDone=false;
    try{await Promise.all([uploadLoop().finally(()=>{uploadDone=true;wake();}),...Array.from({length:concurrency},()=>generateLoop(()=>uploadDone))]);}
    finally{running.current=false;if(alive.current){setBusy(false);if(!paused.current)setNotice("本轮批量处理结束，请查看每份文件的结果。");else setNotice(previous=>previous.startsWith("正在暂停")?"已暂停，当前已开始的任务均已结束；可继续处理等待中的文件。":previous);}}
  }
  function retry(row:Entry){if(busy)return;if(!row.saved&&inputError(row)){setNotice(inputError(row));return;}update(row.id,{phase:row.saved?"queued":"waiting",message:""});}
  const done=rows.filter(r=>["complete","saved"].includes(r.phase)).length,errors=rows.filter(r=>["failed","uncertain"].includes(r.phase)).length;
  return <section className="batch-upload document-detail" aria-label="批量上传">
    <div className="batch-heading"><h2>批量上传 · {rows.length} 份</h2><button type="button" className="text-button" disabled={busy} onClick={()=>{if(!pending||window.confirm("放弃尚未交付的批量任务并返回吗？已保存原件会保留。"))onClose();}}>返回文件选择</button></div>
    <p className="muted">上传平稳进行，摘要可并行生成。原件与摘要分别显示结果；关闭或刷新页面会丢失尚未交付的任务。</p>
    <div className="batch-controls">
      <label>摘要同时处理数量<select aria-label="摘要同时处理数量" disabled={busy||!policyReady} value={concurrency} onChange={event=>setConcurrency(Number(event.target.value))}>{Array.from({length:limits.generationConcurrency},(_,i)=><option key={i+1} value={i+1}>{i+1} 份</option>)}</select></label>
      <label>待上传文件统一类型<select aria-label="批量文件类型" disabled={busy} onChange={event=>{for(const row of entries.current.filter(r=>r.phase==="waiting"&&!r.uploadId))update(row.id,{category:event.target.value as Entry["category"]});}} defaultValue="archive"><option value="archive">普通文档</option><option value="score">曲谱</option></select></label>
    </div>
    <p className="muted">并行数量只控制本批任务；其他页面和成员的任务也会占用服务额度。</p>
    <p className="muted">原件合计 {mb(rows.reduce((sum,r)=>sum+r.file.size,0))}；预计首次上行约 {mb(batchTransferBytes(rows))}（含可解析文字文件的第二路交付，不含重试及请求头）。</p>
    <p role="status" aria-live="polite">已保存并处理 {done} / {rows.length} 份 · 需要处理 {errors} 份{busy?" · 正在进行":""}</p>
    {notice&&<p className="batch-notice" role="status">{notice}</p>}
    <div className="actions">{busy?<button type="button" className="button secondary" disabled={pauseRequested} onClick={()=>stop("正在暂停：当前已开始的任务会继续完成，之后不再派发新任务。")}>{pauseRequested?"等待当前任务结束…":"暂停后续任务"}</button>:<button type="button" className="button primary" disabled={!policyReady||checking||!rows.some(r=>["waiting","queued","uncertain"].includes(r.phase))} onClick={()=>void run()}>{checking?"核对后台结果…":rows.some(r=>r.phase==="uncertain")?"核对结果后继续":"开始／继续处理"}</button>}</div>
    <div className="batch-list">{rows.map(row=>{
      const editable=!busy&&!row.saved&&!row.uploadId;
      return <article className="batch-item" key={row.id}>
        <div className="batch-item-heading"><strong>{row.filename}</strong><span>{names[row.phase]}{row.phase==="uploading"||row.phase==="delivering"?` ${row.progress}%`:""}</span></div>
        {row.file.archiveOrigin&&<p className="muted archive-path">原始路径：{row.file.archiveOrigin.path}</p>}
        <p className="muted">{mb(row.file.size)} · 原件{row.saved?"已保存":"尚未确认保存"}</p>
        {row.message&&<p className={row.phase==="failed"?"form-error":"muted"}>{row.message}</p>}
        {!row.saved&&<details><summary>文件名称与曲谱设置</summary><div className="admin-fields">
          <label className="wide-field">文件名称<input aria-label={`文件名称 ${row.file.name}`} disabled={!editable} value={row.filename} maxLength={200} onChange={event=>update(row.id,{filename:event.target.value})}/></label>
          <label className="wide-field">文件类型<select aria-label={`文件类型 ${row.file.name}`} disabled={!editable} value={row.category} onChange={event=>update(row.id,{category:event.target.value as Entry["category"]})}><option value="archive">普通文档</option><option value="score">曲谱</option></select></label>
          {row.category==="score"&&<><label className="wide-field">原文曲名（选填）<input aria-label={`原文曲名 ${row.file.name}`} disabled={!editable} value={row.originalTitle} maxLength={200} onChange={event=>update(row.id,{originalTitle:event.target.value,confirmed:false})}/></label>
            {row.originalTitle.trim()&&<><label className="wide-field">作者线索（选填）<input aria-label={`作者线索 ${row.file.name}`} disabled={!editable} value={row.authorHint} maxLength={300} onChange={event=>update(row.id,{authorHint:event.target.value,confirmed:false})}/></label><label className="score-name-confirm wide-field"><input type="checkbox" disabled={!editable} checked={row.confirmed} onChange={event=>update(row.id,{confirmed:event.target.checked})}/>我已核对原文曲名对应这份曲谱</label></>}
          </>}
        </div></details>}
        <div className="actions">{row.saved&&<a className="text-button" href={`/library?file=${row.saved.id}`}>查看资料</a>}{row.phase==="failed"&&!row.file.blockedReason&&<button type="button" className="small-button" disabled={busy} onClick={()=>retry(row)}>{row.saved?"仅重试摘要":row.uploadId?"重试核对保存":"改名或核对后重试"}</button>}</div>
      </article>;
    })}</div>
  </section>;
}
