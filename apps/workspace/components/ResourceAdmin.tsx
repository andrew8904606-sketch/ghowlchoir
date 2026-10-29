"use client";
import { useEffect, useRef, useState } from "react";
import type { Resource } from "../lib/resources";
import { validFilename } from "../lib/library-search.mjs";
import { fileFeedback, responseFeedback } from "../lib/file-feedback.mjs";
import Link from "next/link";
import UploadProcessingStatus from "./UploadProcessingStatus";
import { uploadContentHash } from "../lib/document-generation-client";

export default function ResourceAdmin({ showChannelProbe = false }: { showChannelProbe?: boolean }) {
  const [file, setFile] = useState<File | null>(null), [name, setName] = useState("");
  const [phase, setPhase] = useState<"ready" | "authorizing" | "uploading" | "saving" | "done">("ready");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(""), [resultId, setResultId] = useState("");
  const [resultVersion,setResultVersion]=useState<string|undefined>(),[resultGeneration,setResultGeneration]=useState<Resource["generation"]>(),[delivering,setDelivering]=useState(false);
  const [conflict, setConflict] = useState<Resource | null>(null), [cleanupPending, setCleanupPending] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null), requestRef = useRef(false);
  const pendingId = useRef<string | null>(null), transfer = useRef<XMLHttpRequest | null>(null);
  const busy = phase !== "ready" && phase !== "done";
  const ext = file?.name.match(/\.[^.]+$/)?.[0] || "";
  const filename = name + ext;
  const dirty = !!file && phase !== "done";
  useEffect(() => () => transfer.current?.abort(), []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const leave = (event: MouseEvent) => {
      const link = (event.target as Element).closest("a[href]");
      if (link && !window.confirm("离开后不保留本次文件选择和填写内容，未完成的上传可能中断。确定离开吗？")) { event.preventDefault(); event.stopPropagation(); }
    };
    window.addEventListener("beforeunload", warn); document.addEventListener("click", leave, true);
    return () => { window.removeEventListener("beforeunload", warn); document.removeEventListener("click", leave, true); };
  }, [dirty]);
  async function upload(overwrite?: Resource) {
    if (!file || requestRef.current) return;
    if (!validFilename(filename) || !name.trim()) { setError("请填写有效的文件名称。"); nameRef.current?.focus(); return; }
    if (!file.size) { setError("文件为空，请重新选择。"); return; }
    requestRef.current = true; setError(""); setConflict(null);
    let failedTransfer = false;
    try {
      if (!pendingId.current) {
        setPhase("authorizing"); setProgress(0);
        const sha256 = await uploadContentHash(file,filename);
        const authorization = await fetch("/api/admin/uploads", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filename, bytes: file.size, sha256, ...(overwrite ? { overwrite: overwrite.id, revision: overwrite.updated } : {}) }) });
        if (authorization.status === 409) {
          const data = await authorization.clone().json();
          if (data.code === "FILENAME_EXISTS") { setConflict(data.existing); setPhase("ready"); return; }
        }
        if (!authorization.ok) { const feedback = await responseFeedback(authorization); setError(`${feedback.title}：${feedback.message}${feedback.requestId ? `（问题编号：${feedback.requestId}）` : ""}`); setPhase("ready"); return; }
        const ticket = await authorization.json();
        const target = new URL(ticket.url);
        if (target.protocol !== "https:" || !/^[a-z0-9-]+\.cos\.[a-z0-9-]+\.myqcloud\.com$/.test(target.hostname) ||
            ticket.headers?.["Content-Type"] !== "application/octet-stream" || ticket.headers?.["x-cos-forbid-overwrite"] !== "true") throw new Error("INVALID_UPLOAD_TARGET");
        pendingId.current = ticket.uploadId;
        setPhase("uploading");
        // A lost PUT response is ambiguous. Always ask the server to verify the object next.
        await new Promise<void>(resolve => {
          const xhr = new XMLHttpRequest(); transfer.current = xhr;
          xhr.open("PUT", ticket.url); xhr.withCredentials = false;
          xhr.setRequestHeader("Content-Type", "application/octet-stream"); xhr.setRequestHeader("x-cos-forbid-overwrite", "true");
          xhr.upload.onprogress = event => { if (event.lengthComputable) setProgress(Math.min(100, Math.round(event.loaded * 100 / event.total))); };
          xhr.onload = () => { failedTransfer = xhr.status < 200 || xhr.status >= 300; resolve(); };
          xhr.onerror = () => { failedTransfer = true; resolve(); }; xhr.onabort = () => { failedTransfer = true; resolve(); };
          xhr.send(file);
        });
        transfer.current = null;
      }
      setPhase("saving");
      const response = await fetch("/api/admin/uploads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ uploadId: pendingId.current }) });
      if (!response.ok) {
        const receipt = await response.clone().json().catch(() => ({})), code = receipt.code;
        if (["UPLOAD_NOT_RECEIVED", "UPLOAD_EXPIRED", "COS_OBJECT_SIZE_MISMATCH", "FILE_CHANGED"].includes(code)) pendingId.current = null;
        const feedback = code === "UPLOAD_NOT_RECEIVED" && failedTransfer ? fileFeedback("DIRECT_UPLOAD_FAILED", receipt.requestId) : await responseFeedback(response);
        setError(`${feedback.title}：${feedback.message}${feedback.requestId ? `（问题编号：${feedback.requestId}）` : ""}`); setPhase("ready"); return;
      }
      const data = await response.json(); setResultId(data.id);setResultVersion(data.documentVersion);setResultGeneration(data.generation); setCleanupPending(!!data.cleanupPending); setPhase("done");
    } catch { setError("本次上传未确认完成，请先刷新资料列表核对，再决定是否重试。"); setPhase("ready"); }
    finally { requestRef.current = false; }
  }
  function reset() { pendingId.current = null; setFile(null); setName(""); setConflict(null); setPhase("ready"); setError(""); setCleanupPending(false); setProgress(0); }
  return <>
    <div className="file-page-links"><Link className="back-link" href="/library">← 返回资料档案</Link></div>
    <form className="admin-form document-detail upload-form" onSubmit={event => { event.preventDefault(); void upload(); }}>
      <h2>上传文件</h2>
      {phase !== "done" && <p className="muted">文字型 PDF、DOCX、DOC、XLSX、TXT 和 Markdown 保存后自动整理摘要与关键词；其他文件仅保存原件。</p>}
      {phase !== "done" ? <>
        <div className="admin-fields">
          <label className="wide-field">选择文件<input type="file" disabled={busy} accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.mscz,.mscx,.mp3,.m4a,.mid,.midi,.wav,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.csv,.zip" onChange={event => {
            pendingId.current = null; const next = event.target.files?.[0] || null; setFile(next); setName(next ? next.name.replace(/\.[^.]+$/, "") : ""); setConflict(null); setError("");
          }} /></label>
          {file && <label className="wide-field">文件名称<div className="filename-input"><input aria-label="文件名称" ref={nameRef} value={name} maxLength={200 - ext.length} disabled={busy} onChange={event => { pendingId.current = null; setName(event.target.value); setConflict(null); }} required /><span>{ext}</span></div></label>}
        </div>
        {file && <p className="muted">{(file.size / 1024 / 1024).toFixed(2)} MB</p>}
        <p className="muted">曲谱和配套音频请使用曲目完整名称。</p>
        {conflict && <section className="upload-conflict" aria-label="同名文件提示"><p>已有同名文件“{conflict.filename}”。覆盖将替换原件，保留人工关键词。</p><div className="actions">
          <button type="button" className="small-button" onClick={() => { setConflict(null); nameRef.current?.focus(); }}>修改名称</button>
          <button type="button" className="small-button" onClick={() => void upload(conflict)}>覆盖原文件</button>
          <button type="button" className="small-button" onClick={reset}>取消上传</button>
        </div></section>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {busy && <p className="muted" role="status">{phase === "authorizing" ? "正在准备上传…" : phase === "uploading" ? `正在上传 ${progress}%` : "正在核对并保存…"}</p>}
        {!conflict && <button type="submit" className="button primary" disabled={!file || busy}>{busy ? "正在上传并保存…" : pendingId.current ? "重试保存" : "上传"}</button>}
      </> : <div className="upload-result"><p role="status">上传完成</p><UploadProcessingStatus key={resultVersion||resultId} resourceId={resultId} version={resultVersion} generation={resultGeneration} autoStartFile={file} showChannelProbe={showChannelProbe} onTransferChange={setDelivering} />{cleanupPending && <p className="form-error" role="alert">文件已可使用，存储清理尚未完成，请联系管理员核实。</p>}<div className="actions"><Link className="button secondary" href={`/library?file=${resultId}`}>查看这份资料</Link><button type="button" className="small-button" disabled={delivering} onClick={reset}>继续上传</button></div></div>}
    </form>
  </>;
}
