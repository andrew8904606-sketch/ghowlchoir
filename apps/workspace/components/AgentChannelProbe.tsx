"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { encodeDocumentChunk } from "../lib/document-generation-client";

type Ticket = { id: string; conversation: string; filename: string; chunks: number; chunkBytes: number; expiresAt: number };
type Receipt = { id: string; state: string; bytes?: number; receivedBytes?: number; totalBytes?: number; sections?: number; tables?: number; format?: string; code?: string; failedStage?: string };
const savedKey = "choir-document-channel-probe";
const failures: Record<string, string> = {
  DOCUMENT_CHANNEL_TASK_NOT_FOUND: "这次验证记录已过期或后台已回收，无法确认结果。请重新选择文件开始验证。",
  DOCUMENT_CHANNEL_BUSY: "后台仍在处理文件，请稍后核对结果。",
  DOCUMENT_CHANNEL_INCOMPLETE: "原件尚未完整交付，请重新开始验证。",
  DOCUMENT_NO_READABLE_TEXT: "没有提取到可读文字。扫描件或图片型 PDF 暂不支持，请使用文字型文件。",
  DOCUMENT_FORMAT_UNSUPPORTED: "暂不支持这种格式，请选择 PDF、DOCX、DOC、XLSX、TXT 或 Markdown。",
  DOCUMENT_FORMAT_MISMATCH: "文件内容与扩展名不符，请检查文件格式。",
  DOCUMENT_ENCODING_UNSUPPORTED: "文字编码暂不支持，请将文本保存为 UTF-8 后重试。",
  DOCUMENT_PASSWORD_REQUIRED: "文件受密码保护，请先解除保护后重试。",
  DOCUMENT_TOO_LARGE: "文件超过大小限制，请选择不超过 100 MB 的文件。",
  DOCUMENT_TEXT_TOO_LARGE: "提取的文字超过当前处理上限，请使用较小的文件。",
  DOCUMENT_TABLE_TOO_LARGE: "表格超过当前处理上限，请缩小工作表后重试。",
  DOCUMENT_TOO_MANY_PAGES: "文件页数超过当前处理上限，请拆分后重试。",
  DOCUMENT_EMPTY: "文件为空，请重新选择。",
  HTTP_404: "解析验证接口不可用，请检查本次部署是否启用了文件解析验证。",
  HTTP_401: "登录已失效，请重新登录后核对结果。",
  HTTP_403: "当前账号没有验证权限，请使用管理员账号。",
};
function feedback(code: string) { return failures[code] || "本次处理未确认完成，请核对后台结果后再决定是否重试。"; }
async function call(action: string, current: Ticket, body?: BodyInit, index?: number) {
  if(action==="chunk"&&body instanceof Blob)body=await encodeDocumentChunk(body);
  const query = new URLSearchParams({ action, id: current.id, ...(index === undefined ? {} : { index: String(index) }) });
  const response = await fetch(`/document-channel?${query}`, { method: "POST", headers: {
    "Makers-Conversation-Id": current.conversation, ...(body ? { "Content-Type": action==="chunk"?"application/json":"application/octet-stream" } : {}),
  }, body });
  if (!response.ok) { const data = await response.json().catch(() => ({})); throw Error(data.code || `HTTP_${response.status}`); }
  return response.status === 204 ? null : response.json();
}
export default function AgentChannelProbe() {
  const [file, setFile] = useState<File | null>(null), [ticket, setTicket] = useState<Ticket | null>(null);
  const [progress, setProgress] = useState(0), [busy, setBusy] = useState(false), [polling, setPolling] = useState(false);
  const [problem, setProblem] = useState(""), [notice, setNotice] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const activeId = useRef<string | null>(null), running = useRef(false);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(savedKey) || "null");
      if (saved?.id && saved?.conversation && saved.expiresAt > Date.now()) {
        activeId.current = saved.id; setTicket(saved); setPolling(true); setNotice("正在核对上次验证结果…");
      } else { localStorage.removeItem(savedKey); if (saved) setNotice("上次验证记录已过期，请重新选择文件。"); }
    } catch { /* A browser without local storage can still run a validation. */ }
  }, []);
  function accept(result: Receipt) {
    if (activeId.current !== result.id) return;
    setReceipt(result); setNotice("");
    if (result.state === "complete") setProblem("");
    if (["complete", "failed"].includes(result.state) || (result.state === "receiving" && !running.current)) setPolling(false);
  }
  useEffect(() => {
    if (!ticket || !polling) return;
    let stopped = false, timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const result = await call("status", ticket!);
        if (stopped) return;
        accept(result);
        if (!["complete", "failed"].includes(result.state) && (result.state !== "receiving" || running.current)) timer = setTimeout(poll, 2000);
      } catch (error) { if (!stopped) { setProblem((error as Error).message); setPolling(false); } }
    }
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [ticket, polling]);
  async function check() {
    if (!ticket) return;
    const current = ticket;
    try {
      const result = await call("status", current);
      if (activeId.current !== current.id) return;
      setProblem(""); accept(result);
      setPolling(["parsing", "parsed"].includes(result.state));
    } catch (error) { if (activeId.current === current.id) setProblem((error as Error).message); }
  }
  async function start() {
    if (!file || running.current) return;
    running.current = true; activeId.current = null;
    setBusy(true); setPolling(false); setTicket(null); setProblem(""); setNotice(""); setReceipt(null); setProgress(0);
    let current: Ticket | null = null;
    try {
      // Invalidate the old recovery pointer before starting a different file.
      try { localStorage.removeItem(savedKey); } catch {}
      const conversation = crypto.randomUUID();
      const response = await fetch("/document-channel?action=start", { method: "POST", headers: {
        "Content-Type": "application/json", "Makers-Conversation-Id": conversation,
      }, body: JSON.stringify({ filename: file.name, bytes: file.size }) });
      if (!response.ok) { const data = await response.json().catch(() => ({})); throw Error(data.code || `HTTP_${response.status}`); }
      current = { ...await response.json(), conversation, filename: file.name };
      if (!current || current.chunkBytes !== 524288 || !Number.isSafeInteger(current.chunks)) throw Error("INVALID_CHANNEL_REPLY");
      activeId.current = current.id; setTicket(current);
      try { localStorage.setItem(savedKey, JSON.stringify(current)); } catch {}
      for (let i = 0; i < current.chunks; i++) {
        await call("chunk", current, file.slice(i * current.chunkBytes, Math.min(file.size, (i + 1) * current.chunkBytes)), i);
        setProgress(Math.round((i + 1) * 100 / current.chunks));
      }
      setReceipt({ id: current.id, state: "parsing", receivedBytes: file.size, totalBytes: file.size });
      // Wait for finish on the server while independently observing its stages.
      const finish = call("finish", current); setPolling(true);
      accept(await finish);
    } catch (error) {
      setProblem((error as Error).message); setPolling(false);
      if (current) { try { const result = await call("status", current); accept(result); setPolling(["parsing", "parsed"].includes(result.state)); } catch {} }
    } finally { running.current = false; setBusy(false); }
  }
  async function clear() {
    if (!ticket || running.current) return;
    const current = ticket;
    try {
      await call("delete", current);
      if (activeId.current !== current.id) return;
      activeId.current = null; setPolling(false);
      try { localStorage.removeItem(savedKey); } catch {}
      setTicket(null); setReceipt(null); setProblem(""); setProgress(0); setNotice("验证记录已清理。");
    } catch (error) { if (activeId.current === current.id) setProblem((error as Error).message); }
  }
  const received = progress === 100 || (!!receipt?.totalBytes && receipt.receivedBytes === receipt.totalBytes);
  const parsed = receipt?.sections !== undefined;
  const failed = receipt?.state === "failed";
  const stage = receipt?.state;
  const status = stage === "complete" ? "接收与解析验证已完成。摘要和关键词未生成。"
    : failed ? "验证未完成，请查看失败原因。"
    : stage === "parsed" ? "文字已提取，正在完成后台断开验证（约 15 秒）…"
    : stage === "parsing" ? "原件已接收，正在提取文字…"
    : busy ? `正在交付文件 ${progress}%…`
    : stage === "receiving" ? "原件尚未完整交付，请重新选择文件开始验证。" : notice;
  const errorCode = receipt?.code || problem;
  return <section className="admin-form document-detail">
    <Link className="back-link" href="/admin/resources">← 返回上传页</Link>
    <p><strong>本页只验证文件接收与文字提取，不会生成摘要或关键词，也不会更新已上传的资料。</strong></p>
    <p>原件和提取正文仅临时处理，不写入正式资料库，不调用付费模型。</p>
    <label>选择测试文件<input type="file" accept=".pdf,.docx,.doc,.xlsx,.txt,.md" disabled={busy} onChange={event => setFile(event.target.files?.[0] || null)} /></label>
    <p>先测试小文件，再测试超过 6 MB 的文字型 PDF。文件交付完成前请保持本页打开。</p>
    <button type="button" className="button primary" disabled={!file || busy || polling} onClick={() => void start()}>{busy ? received ? "正在解析与验证…" : `正在交付文件 ${progress}%` : polling ? "正在核对结果…" : "开始验证"}</button>
    {ticket && <section className="processing-status" aria-label="验证处理状态">
      <h4>{ticket.filename}</h4>
      <ol>
        <li><span>文件接收</span><strong>{received ? "已完成" : busy ? `${progress}%` : "未完成"}</strong></li>
        <li><span>文字提取</span><span>{parsed ? "已完成" : failed && receipt?.failedStage === "parsing" ? "失败" : stage === "parsing" ? "进行中" : "未完成"}</span></li>
        <li><span>接入验证</span><span>{stage === "complete" ? "已完成" : failed ? "失败" : stage === "parsed" ? "进行中" : "待前序完成"}</span></li>
        <li><span>摘要与关键词</span><span>未接入，不执行</span></li>
        <li><span>资料库写入</span><span>不执行</span></li>
      </ol>
      {parsed && <p>已提取 {receipt.sections} 个片段、{receipt.tables} 张表格。文字提取完成不代表内容完整性已验证。</p>}
    </section>}
    {status && <p role="status" aria-live="polite">{status}</p>}
    {errorCode && <p className="form-error" role="alert">{feedback(errorCode)}（问题代码：{errorCode}）</p>}
    {ticket && <div className="actions"><button type="button" className="small-button" onClick={() => void check()}>核对后台结果</button><button type="button" className="small-button" disabled={busy || polling} onClick={() => void clear()}>清理验证记录</button></div>}
  </section>;
}
