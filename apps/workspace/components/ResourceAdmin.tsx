"use client";
import { useEffect, useRef, useState } from "react";
import type { Resource } from "../lib/resources";
import { validFilename } from "../lib/library-search.mjs";
import { responseFeedback } from "../lib/file-feedback.mjs";
import Link from "next/link";

export default function ResourceAdmin() {
  const [file, setFile] = useState<File | null>(null), [name, setName] = useState("");
  const [phase, setPhase] = useState<"ready" | "uploading" | "done">("ready");
  const [error, setError] = useState(""), [resultId, setResultId] = useState("");
  const [conflict, setConflict] = useState<Resource | null>(null), [cleanupPending, setCleanupPending] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null), requestRef = useRef(false);
  const ext = file?.name.match(/\.[^.]+$/)?.[0] || "";
  const filename = name + ext;
  const dirty = !!file && phase !== "done";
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
    requestRef.current = true; setPhase("uploading"); setError(""); setConflict(null);
    try {
      const params = new URLSearchParams({ filename, bytes: String(file.size) });
      if (overwrite) { params.set("overwrite", overwrite.id); params.set("revision", overwrite.updated); }
      const response = await fetch(`/api/admin/uploads?${params}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file });
      if (response.status === 409) {
        const data = await response.clone().json();
        if (data.code === "FILENAME_EXISTS") { setConflict(data.existing); setPhase("ready"); return; }
      }
      if (!response.ok) { const feedback = await responseFeedback(response); setError(`${feedback.title}：${feedback.message}`); setPhase("ready"); return; }
      const data = await response.json(); setResultId(data.id); setCleanupPending(!!data.cleanupPending); setPhase("done");
    } catch { setError("本次上传未确认完成，请先刷新资料列表核对，再决定是否重试。"); setPhase("ready"); }
    finally { requestRef.current = false; }
  }
  function reset() { setFile(null); setName(""); setConflict(null); setPhase("ready"); setError(""); setCleanupPending(false); }
  return <>
    <div className="file-page-links"><Link className="back-link" href="/library">← 返回资料档案</Link></div>
    <form className="admin-form document-detail upload-form" onSubmit={event => { event.preventDefault(); void upload(); }}>
      <h2>上传文件</h2>
      {phase !== "done" ? <>
        <div className="admin-fields">
          <label className="wide-field">选择文件<input type="file" disabled={phase === "uploading"} accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.mscz,.mscx,.mp3,.m4a,.mid,.midi,.wav,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.csv,.zip" onChange={event => {
            const next = event.target.files?.[0] || null; setFile(next); setName(next ? next.name.replace(/\.[^.]+$/, "") : ""); setConflict(null); setError("");
          }} /></label>
          {file && <label className="wide-field">文件名称<div className="filename-input"><input aria-label="文件名称" ref={nameRef} value={name} maxLength={200 - ext.length} disabled={phase === "uploading"} onChange={event => { setName(event.target.value); setConflict(null); }} required /><span>{ext}</span></div></label>}
        </div>
        {file && <p className="muted">{(file.size / 1024 / 1024).toFixed(2)} MB</p>}
        <p className="muted">曲谱和配套音频请使用曲目完整名称。</p>
        {conflict && <section className="upload-conflict" aria-label="同名文件提示"><p>已有同名文件“{conflict.filename}”。覆盖将替换原件，保留人工关键词。</p><div className="actions">
          <button type="button" className="small-button" onClick={() => { setConflict(null); nameRef.current?.focus(); }}>修改名称</button>
          <button type="button" className="small-button" onClick={() => void upload(conflict)}>覆盖原文件</button>
          <button type="button" className="small-button" onClick={reset}>取消上传</button>
        </div></section>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {!conflict && <button type="submit" className="button primary" disabled={!file || phase === "uploading"}>{phase === "uploading" ? "正在上传并保存…" : "上传"}</button>}
      </> : <div className="upload-result"><p role="status">上传完成</p>{cleanupPending && <p className="form-error" role="alert">新文件已可使用，旧原件暂未清理，请联系管理员核实。</p>}<div className="actions"><Link className="button secondary" href={`/library?file=${resultId}`}>查看这份资料</Link><button type="button" className="small-button" onClick={reset}>继续上传</button></div></div>}
    </form>
  </>;
}
