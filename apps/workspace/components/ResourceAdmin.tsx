"use client";
import { useEffect, useRef, useState } from "react";
import type { Resource } from "../lib/resources";
import { validFilename } from "../lib/library-search.mjs";
import { fileFeedback, responseFeedback } from "../lib/file-feedback.mjs";
import Link from "next/link";
import UploadProcessingStatus from "./UploadProcessingStatus";
import { uploadContentHash } from "../lib/document-generation-client";
import Icon from "./Icon";
import BatchUpload from "./BatchUpload";
import { BATCH_MAX_FILES } from "../lib/batch-upload.mjs";
import ArchiveUpload from "./ArchiveUpload";

export default function ResourceAdmin({
  showChannelProbe = false,
}: {
  showChannelProbe?: boolean;
}) {
  const [file, setFile] = useState<File | null>(null),
    [name, setName] = useState("");
  const [phase, setPhase] = useState<
    "ready" | "authorizing" | "uploading" | "saving" | "done"
  >("ready");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(""),
    [resultId, setResultId] = useState("");
  const [resultVersion, setResultVersion] = useState<string | undefined>(),
    [resultGeneration, setResultGeneration] =
      useState<Resource["generation"]>(),
    [delivering, setDelivering] = useState(false);
  const [conflict, setConflict] = useState<Resource | null>(null),
    [cleanupPending, setCleanupPending] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null),
    requestRef = useRef(false);
  const pendingId = useRef<string | null>(null),
    transfer = useRef<XMLHttpRequest | null>(null);
  const [dragging, setDragging] = useState(false);
  const [category,setCategory]=useState<"archive"|"score">("archive");
  const [originalTitle,setOriginalTitle]=useState(""),[authorHint,setAuthorHint]=useState(""),[titleConfirmed,setTitleConfirmed]=useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [batchFiles,setBatchFiles]=useState<File[]>([]);
  const [archiveFile,setArchiveFile]=useState<File|null>(null);
  const busy = phase !== "ready" && phase !== "done";
  const ext = file?.name.match(/\.[^.]+$/)?.[0] || "";
  const filename = name + ext;
  const dirty = !!file && phase !== "done";
  useEffect(() => () => transfer.current?.abort(), []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const leave = (event: MouseEvent) => {
      const link = (event.target as Element).closest("a[href]");
      if (
        link &&
        !window.confirm(
          "离开后不保留本次文件选择和填写内容，未完成的上传可能中断。确定离开吗？",
        )
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", leave, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", leave, true);
    };
  }, [dirty]);
  async function upload(overwrite?: Resource) {
    if (!file || requestRef.current) return;
    if (!validFilename(filename) || !name.trim()) {
      setError("请填写有效的文件名称。");
      nameRef.current?.focus();
      return;
    }
    if (!file.size) {
      setError("文件为空，请重新选择。");
      return;
    }
    if(category==="score"&&originalTitle.trim()&&!titleConfirmed){setError("请先核对原文曲名，并勾选确认后上传。");return;}
    requestRef.current = true;
    setError("");
    setConflict(null);
    let failedTransfer = false;
    try {
      if (!pendingId.current) {
        setPhase("authorizing");
        setProgress(0);
        const sha256 = await uploadContentHash(file, filename);
        const authorization = await fetch("/api/admin/uploads", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            filename,
            bytes: file.size,
            sha256,
            category:overwrite?.category==="handbook"&&category==="archive"?undefined:category,
            ...(category==="score"&&originalTitle.trim()?{scoreSearch:{originalTitle:originalTitle.trim(),authorHint:authorHint.trim(),confirmed:titleConfirmed}}:{}),
            ...(overwrite
              ? { overwrite: overwrite.id, revision: overwrite.updated }
              : {}),
          }),
        });
        if (authorization.status === 409) {
          const data = await authorization.clone().json();
          if (data.code === "FILENAME_EXISTS") {
            setConflict(data.existing);
            setPhase("ready");
            return;
          }
        }
        if (!authorization.ok) {
          const feedback = await responseFeedback(authorization);
          setError(
            `${feedback.title}：${feedback.message}${feedback.requestId ? `（问题编号：${feedback.requestId}）` : ""}`,
          );
          setPhase("ready");
          return;
        }
        const ticket = await authorization.json();
        const target = new URL(ticket.url);
        if (
          target.protocol !== "https:" ||
          !/^[a-z0-9-]+\.cos\.[a-z0-9-]+\.myqcloud\.com$/.test(
            target.hostname,
          ) ||
          ticket.headers?.["Content-Type"] !== "application/octet-stream" ||
          ticket.headers?.["x-cos-forbid-overwrite"] !== "true"
        )
          throw new Error("INVALID_UPLOAD_TARGET");
        pendingId.current = ticket.uploadId;
        setPhase("uploading");
        // A lost PUT response is ambiguous. Always ask the server to verify the object next.
        await new Promise<void>((resolve) => {
          const xhr = new XMLHttpRequest();
          transfer.current = xhr;
          xhr.open("PUT", ticket.url);
          xhr.withCredentials = false;
          xhr.setRequestHeader("Content-Type", "application/octet-stream");
          xhr.setRequestHeader("x-cos-forbid-overwrite", "true");
          xhr.upload.onprogress = (event) => {
            if (event.lengthComputable)
              setProgress(
                Math.min(100, Math.round((event.loaded * 100) / event.total)),
              );
          };
          xhr.onload = () => {
            failedTransfer = xhr.status < 200 || xhr.status >= 300;
            resolve();
          };
          xhr.onerror = () => {
            failedTransfer = true;
            resolve();
          };
          xhr.onabort = () => {
            failedTransfer = true;
            resolve();
          };
          xhr.send(file);
        });
        transfer.current = null;
      }
      setPhase("saving");
      const response = await fetch("/api/admin/uploads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uploadId: pendingId.current }),
      });
      if (!response.ok) {
        const receipt = await response
            .clone()
            .json()
            .catch(() => ({})),
          code = receipt.code;
        if (
          [
            "UPLOAD_NOT_RECEIVED",
            "UPLOAD_EXPIRED",
            "COS_OBJECT_SIZE_MISMATCH",
            "FILE_CHANGED",
          ].includes(code)
        )
          pendingId.current = null;
        const feedback =
          code === "UPLOAD_NOT_RECEIVED" && failedTransfer
            ? fileFeedback("DIRECT_UPLOAD_FAILED", receipt.requestId)
            : await responseFeedback(response);
        setError(
          `${feedback.title}：${feedback.message}${feedback.requestId ? `（问题编号：${feedback.requestId}）` : ""}`,
        );
        setPhase("ready");
        return;
      }
      const data = await response.json();
      setResultId(data.id);
      setResultVersion(data.documentVersion);
      setResultGeneration(data.generation);
      setCleanupPending(!!data.cleanupPending);
      setPhase("done");
    } catch {
      setError("本次上传未确认完成，请先刷新资料列表核对，再决定是否重试。");
      setPhase("ready");
    } finally {
      requestRef.current = false;
    }
  }
  function choose(next: File | null) {
    pendingId.current = null;
    setFile(next);
    setCategory("archive");
    setOriginalTitle("");setAuthorHint("");setTitleConfirmed(false);
    setName(next ? next.name.replace(/\.[^.]+$/, "") : "");
    setConflict(null);
    setError("");
  }
  function reset() {
    choose(null);
    if (fileInput.current) fileInput.current.value = "";
    setPhase("ready");
    setCleanupPending(false);
    setProgress(0);
  }
  function chooseFiles(selection:FileList|null){
    if(!selection?.length)return;
    if(selection.length===1&&/\.(rar|7z|tar|gz)$/i.test(selection[0].name)){choose(null);setError("目前支持展开ZIP压缩包；RAR、7z、tar等格式请先在本地转为ZIP。");return;}
    if(selection.length>BATCH_MAX_FILES){setError(`一次最多选择 ${BATCH_MAX_FILES} 份文件，请分批选择；尚未开始上传。`);return;}
    if(selection.length===1&&/\.zip$/i.test(selection[0].name)){choose(null);setArchiveFile(selection[0]);return;}
    if(selection.length>1){choose(null);setBatchFiles(Array.from(selection));}else choose(selection[0]);
  }
  if(archiveFile)return <ArchiveUpload file={archiveFile} onClose={()=>{setArchiveFile(null);reset();}} onUploadArchive={()=>{choose(archiveFile);setArchiveFile(null);}}/>;
  if(batchFiles.length)return <BatchUpload files={batchFiles} onClose={()=>{setBatchFiles([]);reset();}}/>;
  return (
    <>
      <a className="back-link" href="/library">
        ← 返回资料档案
      </a>
      <form
        className="admin-form document-detail upload-form"
        aria-label="上传文件"
        onSubmit={(event) => {
          event.preventDefault();
          void upload();
        }}
      >
        {phase !== "done" ? (
          <>
            <ol className="upload-steps" aria-label="上传步骤">
              <li data-active={!file}>1 选择文件</li>
              <li data-active={!!file && !busy}>2 确认名称</li>
              <li data-active={busy}>3 上传并保存</li>
            </ol>
            <div
              className={`file-picker-area ${dragging ? "is-dragging" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                if (!busy) setDragging(true);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node))
                  setDragging(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                if (!busy && event.dataTransfer.files.length) {
                  chooseFiles(event.dataTransfer.files);
                }
              }}
            >
              {file && (
                <div className="selected-file">
                  <span className="file-icon">
                    <Icon name="files" />
                  </span>
                  <div>
                    <strong>{file.name}</strong>
                    <p>
                      {(file.size / 1024 / 1024).toFixed(2)} MB ·{" "}
                      {busy ? "正在处理" : "待上传"}
                    </p>
                  </div>
                  {!busy && (
                    <button
                      className="icon-button"
                      type="button"
                      aria-label="移除所选文件"
                      onClick={reset}
                    >
                      <Icon name="close" />
                    </button>
                  )}
                </div>
              )}
              <label className={`file-picker ${file ? "change-file" : ""}`}>
                {!file && (
                  <>
                    <Icon name="upload" />
                    <strong>选择文件，或拖放到此处</strong>
                    <span>支持多选 · 单个 ZIP 可展开子文件夹并批量整理</span>
                  </>
                )}
                {file && <span>{busy ? "文件已选定" : "更换文件"}</span>}
                <input
                  ref={fileInput}
                  type="file"
                  multiple
                  aria-label="选择文件"
                  disabled={busy}
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.mscz,.mscx,.mp3,.m4a,.mid,.midi,.wav,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.csv,.zip"
                  onChange={(event) => chooseFiles(event.target.files)}
                />
              </label>
            </div>
            <div className="admin-fields">
              {file && (
                <><label className="wide-field">
                  文件名称
                  <div className="filename-input">
                    <input
                      aria-label="文件名称"
                      ref={nameRef}
                      value={name}
                      maxLength={200 - ext.length}
                      disabled={busy}
                      onChange={(event) => {
                        pendingId.current = null;
                        setName(event.target.value);
                        setConflict(null);
                      }}
                      required
                    />
                    <span>{ext}</span>
                  </div>
                </label>
                <label className="wide-field">文件类型<select aria-label="文件类型" value={category} disabled={busy} onChange={event=>{pendingId.current=null;setCategory(event.target.value as "archive"|"score");}}>
                  <option value="archive">普通文档</option><option value="score">曲谱</option>
                </select></label>
                {category==="score"&&<fieldset className="score-name-fields wide-field">
                  <legend>原文曲名核对</legend>
                  <p className="muted">外文曲谱建议填写原文名称。确认后直接按原名搜索歌词，跳过自动名称对应；中文原作也可填写原名。</p>
                  <label>原文曲名（选填）<input aria-label="原文曲名" value={originalTitle} maxLength={200} disabled={busy}
                    onChange={event=>{pendingId.current=null;setOriginalTitle(event.target.value);setTitleConfirmed(false);}} placeholder="填写曲谱上的原文名称"/></label>
                  {originalTitle.trim()&&<>
                    <label>作者线索（选填）<input aria-label="作者线索" value={authorHint} maxLength={300} disabled={busy}
                      onChange={event=>{pendingId.current=null;setAuthorHint(event.target.value);setTitleConfirmed(false);}} placeholder="例如作曲、作词或编曲者"/></label>
                    <label className="score-name-confirm"><input type="checkbox" checked={titleConfirmed} disabled={busy} required
                      onChange={event=>{pendingId.current=null;setTitleConfirmed(event.target.checked);}}/>我已核对，原文曲名对应本次上传的曲谱</label>
                  </>}
                </fieldset>}
                </>
              )}
            </div>
            {file && (
              <p className="muted naming-hint">
                {category==="score"?(originalTitle.trim()?(titleConfirmed?"将按已确认的原文曲名检索网页正文并核对歌词来源。":"请核对原文曲名并勾选确认。"):"将根据文件名查证作品，再按原名查找歌词。资料页可查看来源、选择候选或补充作者重新检索，无需重复上传。"):"曲谱和配套音频请使用曲目完整名称。"}
              </p>
            )}
            {conflict && (
              <section className="upload-conflict" aria-label="同名文件提示">
                <p>
                  已有同名文件“{conflict.filename}
                  ”。覆盖将替换原件，保留人工关键词。
                </p>
                <div className="actions">
                  <button
                    type="button"
                    className="small-button"
                    onClick={() => {
                      setConflict(null);
                      nameRef.current?.focus();
                    }}
                  >
                    修改名称
                  </button>
                  <button
                    type="button"
                    className="small-button"
                    onClick={() => void upload(conflict)}
                  >
                    覆盖原文件
                  </button>
                  <button
                    type="button"
                    className="small-button"
                    onClick={reset}
                  >
                    取消上传
                  </button>
                </div>
              </section>
            )}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            {busy && (
              <div className="upload-progress">
                <p role="status">
                  {phase === "authorizing"
                    ? "正在准备上传…"
                    : phase === "uploading"
                      ? `正在上传 ${progress}%`
                      : "正在核对并保存…"}
                </p>
                <progress
                  aria-label="文件上传进度"
                  max="100"
                  value={
                    phase === "uploading"
                      ? progress
                      : phase === "saving"
                        ? 100
                        : undefined
                  }
                />
                <p className="muted">文件保存完成前，请保持此页打开。</p>
              </div>
            )}
            {!conflict && (
              <div className="upload-submit">
                <p className="muted">
                  {category==="score"?"保存后将联网整理词曲作者与歌词，结果需人工复核。":"支持的文字文件将在保存后整理摘要与关键词。"}
                </p>
                <button
                  type="submit"
                  className="button primary"
                  disabled={!file || busy}
                >
                  {busy
                    ? "正在上传并保存…"
                    : pendingId.current
                      ? "重试保存"
                      : "上传"}
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="upload-result">
            <div className="upload-success">
              <Icon name="check" />
              <div>
                <h2 role="status">上传完成</h2>
                <p>{filename}</p>
              </div>
            </div>
            <UploadProcessingStatus
              key={resultVersion || resultId}
              resourceId={resultId}
              version={resultVersion}
              generation={resultGeneration}
              autoStartFile={file}
              showChannelProbe={showChannelProbe}
              onTransferChange={setDelivering}
            />
            {cleanupPending && (
              <p className="form-error" role="alert">
                文件已可使用，存储清理尚未完成，请联系管理员核实。
              </p>
            )}
            <div className="actions">
              <Link
                className="button primary"
                href={`/library?file=${resultId}`}
              >
                查看这份资料
              </Link>
              <button
                type="button"
                className="button secondary"
                disabled={delivering}
                onClick={reset}
              >
                继续上传
              </button>
            </div>
          </div>
        )}
      </form>
    </>
  );
}
