"use client";
import { useState } from "react";
import type { Resource } from "../lib/resources";
import FileNotice, { type Notice } from "./FileNotice";
import { fileFeedback, responseFeedback } from "../lib/file-feedback.mjs";
export default function ResourceAdmin({
  resources,
  review,
  department,
}: {
  resources: Resource[];
  review: boolean;
  department: string;
}) {
  const [category, setCategory] = useState("archive"),
    [preview, setPreview] = useState("pdf"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    const fields = Object.fromEntries(form);
    try {
      const r = await fetch(
        review ? "/api/admin/resources" : "/api/admin/uploads",
        {
          method: "POST",
          headers: review ? { "Content-Type": "application/json" } : undefined,
          body: review ? JSON.stringify(fields) : form,
        },
      );
      if (!r.ok) {
        setNotice(await responseFeedback(r));
        return;
      }
      window.location.reload();
    } catch {
      setNotice(fileFeedback("UNKNOWN"));
    } finally {
      setBusy(false);
    }
  }
  async function withdraw(id: string) {
    if (!confirm("撤下后，新的预览和下载请求会被拒绝。确定撤下这份资料吗？"))
      return;
    setBusy(true);
    try {
      const r = await fetch("/api/admin/resources", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (r.ok) window.location.reload();
      else setNotice(await responseFeedback(r));
    } catch {
      setNotice(fileFeedback("UNKNOWN"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <FileNotice notice={notice} onClose={() => setNotice(null)} />
      {!review && (
        <button
          className="small-button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await fetch("/api/admin/storage", { method: "POST" });
              setNotice(r.ok ? { title: "资料库连接正常", message: "已成功连接坚果云专用目录。" } : await responseFeedback(r));
            } catch {
              setNotice(fileFeedback("UNKNOWN"));
            } finally {
              setBusy(false);
            }
          }}
        >
          检查坚果云连接
        </button>
      )}
      <form className="admin-form document-detail" onSubmit={submit}>
        <h2>{review ? "登记一份示例资料" : "上传并归档一份资料"}</h2>
        <p className="muted">
          {review
            ? "填写后可在列表体验。本地示例使用同一份测试PDF，退出后不会保留。"
            : "文件上传至坚果云，后端独立保存资料索引。单个文件最多4MB；PDF可站内预览，其他格式及曲谱仅下载。"}
        </p>
        <div className="admin-fields">
          <label>
            资料标题
            <input name="title" required maxLength={200} />
          </label>
          <label>
            学年
            <input
              name="year"
              required
              defaultValue={review ? "示例学年" : ""}
              maxLength={30}
            />
          </label>
          <label>
            资料类型
            <select
              name="category"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                if (e.target.value === "score") setPreview("none");
              }}
            >
              <option value="archive">历史资料</option>
              <option value="handbook">岗位经验</option>
              <option value="score">曲谱</option>
            </select>
          </label>
          <label>
            所属范围
            <select name="department">
              <option value={department}>本部门团干</option>
              <option value="all">全体有效团干</option>
            </select>
          </label>
          <label>
            版本
            <input name="version" defaultValue="v1" required maxLength={30} />
          </label>
          <label>
            阅读方式
            <select
              name="previewMode"
              value={preview}
              onChange={(e) => setPreview(e.target.value)}
            >
              <option value="none">仅下载</option>
              {category !== "score" && (
                <option value="pdf">站内PDF预览及下载</option>
              )}
            </select>
          </label>
          <label className="wide-field">
            资料说明
            <textarea name="summary" required maxLength={2000} />
          </label>
          {!review && (
            <label className="wide-field">
              选择文件
              <input
                name="file"
                type="file"
                required
                accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.csv,.zip,.jpg,.jpeg,.png"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f && !f.name.toLowerCase().endsWith(".pdf"))
                    setPreview("none");
                }}
              />
            </label>
          )}
        </div>
        <p role="alert" className="form-error">
          {error}
        </p>
        <button className="button primary" disabled={busy}>
          {busy ? "正在保存…" : review ? "登记示例资料" : "上传并归档"}
        </button>
      </form>
      <h2 className="admin-list-title">后端文件索引</h2>
      <p className="muted">
        包括已发布、已撤下及未完成上传。未完成上传不会向资料读者开放。
      </p>
      <div className="resource-list">
        {resources.map((r) => (
          <article className="resource-row" key={r.id}>
            <div className="resource-copy">
              {r.status === "published" ? (
                <a href={`/library/${r.id}`}>
                  <h3>{r.title}</h3>
                </a>
              ) : (
                <h3>{r.title}</h3>
              )}
              <p>
                {r.filename} · {Math.ceil(r.bytes / 1024)} KB ·{" "}
                {r.status === "published"
                  ? "已发布"
                  : r.status === "source-missing"
                    ? "源文件已移除"
                  : r.status === "withdrawn"
                    ? "已撤下"
                    : r.uploadState === "failed"
                      ? "上传失败或未确认，请核对网盘"
                      : "上传尚未完成"}{" "}
                · {r.version} ·{" "}
                {r.transferBlocked ? "超出网站传输上限" : r.previewMode === "pdf" ? "站内预览及下载" : "仅下载"}
              </p>
            </div>
            <button
              className="small-button"
              disabled={busy || r.status !== "published"}
              onClick={() => withdraw(r.id)}
            >
              撤下
            </button>
          </article>
        ))}
      </div>
    </>
  );
}
