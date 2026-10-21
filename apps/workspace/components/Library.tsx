"use client";
import { useMemo, useState } from "react";
import type { Resource } from "../lib/resources";
export default function Library({
  resources,
  scores = false,
}: {
  resources: Resource[];
  scores?: boolean;
}) {
  const [q, setQ] = useState(""),
    [category, setCategory] = useState("all");
  const filtered = useMemo(
    () =>
      resources.filter(
        (r) =>
          (scores ? r.category === "score" : r.category !== "score") &&
          (category === "all" || r.category === category) &&
          `${r.title} ${r.summary}`.includes(q.trim()),
      ),
    [resources, scores, q, category],
  );
  return (
    <>
      <div className="library-filter">
        <label>
          搜索资料
          <input
            type="search"
            placeholder="输入标题或关键词…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        {!scores && (
          <label>
            资料类型
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="all">全部类型</option>
              <option value="archive">历史档案</option>
              <option value="handbook">岗位经验</option>
            </select>
          </label>
        )}
        <span aria-live="polite">{filtered.length} 份可访问资料</span>
      </div>
      <div className="resource-list">
        {filtered.map((r) => (
          <article className="resource-row" key={r.id}>
            <span
              className={`file-icon ${r.category === "score" ? "score-icon" : ""}`}
              aria-hidden="true"
            >
              {r.category === "score" ? "♩" : "▤"}
            </span>
            <div className="resource-copy">
              <a href={`/library/${r.id}`}>
                <h3>{r.title}</h3>
              </a>
              <p>{r.summary}</p>
              <div className="resource-meta">
                <span>{r.year}</span>
                <span>{r.version}</span>
                <span>{r.transferBlocked ? "文件较大，请联系管理员获取" : r.previewMode === "pdf" ? "可站内预览" : "仅下载"}</span>
              </div>
            </div>
            <div className="resource-actions">
              {r.previewMode === "pdf" && (
                <a className="small-button" href={`/library/${r.id}/preview`}>
                  预览 ↗
                </a>
              )}
              {!r.transferBlocked && <a
                className="small-button"
                href={`/api/resources/${r.id}/download`}
              >
                下载 ↓
              </a>}
            </div>
          </article>
        ))}
      </div>
      {!filtered.length && (
        <div className="empty">
          <span>♪</span>
          <h2>还没有符合条件的资料</h2>
          <p>试试其他关键词；新资料会在管理员归档后出现。</p>
        </div>
      )}
    </>
  );
}
