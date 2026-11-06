"use client";
import {useEffect,useState} from "react";
import BatchUpload from "./BatchUpload";
import {openUploadArchive} from "../lib/archive-upload.mjs";
import {fileFeedback} from "../lib/file-feedback.mjs";
type Manifest=Awaited<ReturnType<typeof openUploadArchive>>;
export default function ArchiveUpload({file,onClose,onUploadArchive}:{file:File;onClose:()=>void;onUploadArchive:()=>void}) {
  const [manifest,setManifest]=useState<Manifest|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(""),[encoding,setEncoding]=useState("auto"),[processing,setProcessing]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();let current:Manifest|undefined;
    setBusy(true);setError("");setManifest(null);
    openUploadArchive(file,{encoding,signal:controller.signal}).then(value=>{
      current=value;if(controller.signal.aborted){void value.dispose();return;}setManifest(value);
    }).catch(error=>{if(!controller.signal.aborted)setError(fileFeedback(error.code||"ARCHIVE_DAMAGED").message);})
      .finally(()=>{if(!controller.signal.aborted)setBusy(false);});
    return()=>{controller.abort();void current?.dispose();};
  },[file,encoding]);
  if(processing&&manifest)return <BatchUpload files={manifest.files} onClose={onClose}/>;
  const blocked=manifest?.files.filter(item=>item.blockedReason).length||0;
  return <section className="document-detail archive-upload" aria-label="展开压缩包">
    <h2>展开 ZIP 并批量上传</h2><p><strong>{file.name}</strong></p>
    <p>会展开全部子文件夹，每个文件单独保存和整理。压缩包本身不会同时保存；目录路径会随文件记录保留。</p>
    <label>文件名编码<select aria-label="压缩包文件名编码" value={encoding} disabled={busy} onChange={event=>setEncoding(event.target.value)}>
      <option value="auto">自动识别</option><option value="gb18030">简体中文（GBK / GB18030）</option><option value="utf-8">UTF-8</option>
    </select></label>
    {busy&&<p role="status">正在检查压缩包目录，尚未上传任何文件…</p>}
    {error&&<p role="alert" className="form-error">{error}</p>}
    {manifest&&<>
      <p role="status">找到 {manifest.files.length} 个文件，可上传 {manifest.files.length-blocked} 个{blocked?`，另有 ${blocked} 个需要处理`:""}。</p>
      <p className="muted">同名文件会自动区分命名；已有资料不会自动覆盖。文字型 PDF、DOC/DOCX、XLSX、TXT、Markdown 可生成摘要；其他格式会明确显示仅保存原件或不支持的原因。曲谱请在下一步选择“曲谱”。包内另一个 ZIP 仅作为文件保存，不再次展开。</p>
      <ul className="archive-preview">{manifest.files.map((item,index)=><li key={index}><span>{item.archiveOrigin.path}</span>{item.blockedReason&&<strong>{item.blockedReason}</strong>}</li>)}</ul>
      {!!manifest.ignored.length&&<details><summary>未上传 {manifest.ignored.length} 个系统附属文件</summary><ul>{manifest.ignored.map((path,index)=><li key={index}>{path}</li>)}</ul></details>}
      <p className="muted">沿用单批最多100个文件、32层目录；压缩包最多512 MB，解压后合计最多1 GB，单文件最多100 MB。超出整体限制时本次不会开始上传；不支持或过大的单个文件会逐项保留说明。</p>
      <button className="button primary" type="button" disabled={!manifest.files.some(item=>!item.blockedReason)} onClick={()=>setProcessing(true)}>确认文件并进入批量上传</button>
    </>}
    <div className="actions"><button type="button" className="small-button" onClick={onClose}>返回文件选择</button>
      <button type="button" className="text-button" onClick={onUploadArchive}>仅上传压缩包，不展开</button></div>
  </section>;
}
