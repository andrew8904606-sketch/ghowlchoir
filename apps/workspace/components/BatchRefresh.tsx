"use client";
import {useEffect,useRef,useState} from "react";
import type {Resource} from "../lib/resources";
import {generationResponseError} from "../lib/document-generation-client";
import {generationFailure,initialGeneration} from "../lib/document-generation-state.mjs";
import {batchLimits} from "../lib/batch-upload.mjs";
import {fileFeedback} from "../lib/file-feedback.mjs";
export default function BatchRefresh({resources,onUpdated,onClose}:{resources:Resource[];onUpdated:(item:Resource)=>void;onClose:()=>void}) {
  const [rows,setRows]=useState(()=>resources.map(item=>{
    const eligibility=initialGeneration(item.filename,item.bytes,true,item.category);
    const message=!item.documentVersion?'历史资料缺少原件版本记录，暂不能自动更新。':eligibility.state!=='waiting_file'?generationFailure(eligibility.code):'';
    return {item,state:message?'failed':'pending',message};
  }));
  const current=useRef(rows),paused=useRef(false),running=useRef(false),mounted=useRef(true);
  const [busy,setBusy]=useState(false),[limit,setLimit]=useState(0);
  useEffect(()=>{mounted.current=true;fetch('/api/admin/batch-policy',{cache:'no-store'}).then(r=>r.ok?r.json():Promise.reject()).then(p=>{if(mounted.current)setLimit(batchLimits({CHOIR_BATCH_GENERATION_CONCURRENCY:String(p.generationConcurrency)}).generationConcurrency);}).catch(()=>{});return()=>{mounted.current=false;paused.current=true;};},[]);
  function update(id:string,patch:{state:string;message:string}){current.current=current.current.map(row=>row.item.id===id?{...row,...patch}:row);if(mounted.current)setRows(current.current);}
  async function run(){if(running.current||!limit)return;running.current=true;paused.current=false;setBusy(true);let bytes=0,lastStart=0;
    async function worker(){while(mounted.current&&!paused.current){
      const row=current.current.find(r=>r.state==='pending'&&(r.item.category==='score'||bytes+r.item.bytes<=100*1024*1024));
      if(!row){if(current.current.some(r=>r.state==='running')){await new Promise(r=>setTimeout(r,300));continue;}return;}
      const weight=row.item.category==='score'?0:row.item.bytes;bytes+=weight;update(row.item.id,{state:'running',message:'正在更新检索信息…'});
      const start=Math.max(Date.now(),lastStart+600);lastStart=start;await new Promise(r=>setTimeout(r,Math.max(0,start-Date.now())));
      try {
        if(paused.current){update(row.item.id,{state:'pending',message:''});return;}
        const version=row.item.documentVersion!;
        const response=await fetch(`/document-generation?${new URLSearchParams({action:'refresh',version})}`,{method:'POST',headers:{'Content-Type':'application/json','Makers-Conversation-Id':version},body:'{}'});
        if(!response.ok)throw await generationResponseError(response,'refresh');
        const outcome=await response.json();
        const latest=await fetch(`/api/resources/${row.item.id}/generation`,{cache:'no-store'});if(!latest.ok)throw Error('DOCUMENT_STATUS_UNAVAILABLE');
        const {item}=await latest.json();if(mounted.current)onUpdated(item);
        update(row.item.id,{state:'done',message:outcome.retainedPrevious?'未找到新增歌词，已保留此前结果。':'已更新自动检索信息，人工修改保留。'});
      }catch(error){const code=(error as Error).message;update(row.item.id,{state:'failed',message:
        code==='DOCUMENT_SOURCE_UNVERIFIED'?'历史原件缺少校验或存储记录，暂不能自动更新，请联系管理员。':
        code==='SOURCE_NOT_FOUND'?'COS原件不存在，旧摘要已保留。':code.startsWith('COS_')?fileFeedback(code).message:
        code.startsWith('DOCUMENT_')||code.startsWith('SCORE_')?generationFailure(code):'更新未确认，请刷新资料页核对结果后重试；无需重新上传。'});
        if(['DOCUMENT_MODEL_RATE_LIMIT','SCORE_SEARCH_RATE_LIMIT','SCORE_SEARCH_AUTH','DOCUMENT_MODEL_AUTH','LOGIN_REQUIRED','RATE_LIMIT'].includes(code))paused.current=true;
      }finally{bytes-=weight;}
    }}
    try{await Promise.all(Array.from({length:limit},()=>worker()));}finally{running.current=false;if(mounted.current)setBusy(false);}
  }
  return <section className="processing-status" aria-label="批量更新检索信息"><h3>批量更新检索信息 · {rows.length} 份</h3>
    <p>无需重新上传。曲谱重新联网检索；普通文档从COS读取一次原件重新整理，会产生正常的下载和模型用量。人工摘要、人工关键词保留；更新失败保留旧结果。</p>
    <p>关闭页面会停止派发尚未开始的任务。已交付后台的任务可能继续完成，请核对结果后重试。</p>
    <p role="status">已完成 {rows.filter(r=>r.state==='done').length} / {rows.length} 份{!limit?' · 正在获取并发配置，失败时请关闭后重试':''}</p>
    <div className="actions"><button className="small-button" disabled={busy||!limit||!rows.some(r=>r.state==='pending')} onClick={()=>void run()}>开始／继续更新</button>
    {busy?<button className="text-button" onClick={()=>{paused.current=true;}}>暂停后续任务</button>:<button className="text-button" onClick={onClose}>关闭</button>}</div>
    {rows.map(row=><div key={row.item.id} className="batch-item"><strong>{row.item.filename}</strong><p>{row.message||'等待更新'}</p>
    {row.state==='failed'&&row.item.documentVersion&&initialGeneration(row.item.filename,row.item.bytes,true,row.item.category).state==='waiting_file'&&<button className="text-button" disabled={busy} onClick={()=>update(row.item.id,{state:'pending',message:''})}>核对结果后重试</button>}</div>)}
  </section>;
}
