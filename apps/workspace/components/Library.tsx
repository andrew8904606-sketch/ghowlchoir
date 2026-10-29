"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { Resource } from "../lib/resources";
import { searchResources } from "../lib/library-search.mjs";
import { responseFeedback } from "../lib/file-feedback.mjs";
import DownloadButton from "./DownloadButton";
import DeleteButton from "./DeleteButton";
import UploadProcessingStatus from "./UploadProcessingStatus";
type Word = NonNullable<Resource["keywordItems"]>[number];
export default function Library({ resources, scores = false, compact = false, showChannelProbe = false }: { resources: Resource[]; scores?: boolean; compact?: boolean; showChannelProbe?: boolean }) {
  const [items, setItems] = useState(resources), [input, setInput] = useState(""), [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null), [editing, setEditing] = useState<{ resourceId: string; word?: Word; value: string } | null>(null);
  const [saving, setSaving] = useState(false), [error, setError] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const baseline = useMemo(() => items.filter(r => !scores || r.category === "score"), [items, scores]);
  const [matches, setMatches] = useState(() => searchResources(resources.filter(r => !scores || r.category === "score"), ""));
  const keywordInput = useRef<HTMLInputElement>(null), savingRef = useRef(false);
  useEffect(() => {
    const target = new URLSearchParams(window.location.search).get("file");
    const found = resources.find(r => r.id === target);
    if (found) { setOpen(found.id); setInput(found.filename); setQuery(found.filename); setMatches(searchResources(resources, found.filename)); }
  }, [resources]);
  useEffect(() => { if (editing) keywordInput.current?.focus(); }, [editing?.resourceId, editing?.word?.id]);
  function canLeave() { return !savingRef.current && (!editing || window.confirm("放弃这条关键词尚未提交的修改吗？")); }
  function search(value: string) {
    if (!canLeave()) return;
    setEditing(null); setError(""); setQuery(value); setInput(value); setSelected([]); setMatches(searchResources(baseline, value));
  }
  async function save(resourceId: string, value: string | null, word?: Word) {
    if (savingRef.current) return;
    if (value !== null && !value.trim()) { setError("请输入关键词。"); return; }
    savingRef.current = true; setSaving(true); setError("");
    try {
      const response = await fetch(`/api/resources/${resourceId}/keywords`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: word?.id, revision: word?.revision, value }) });
      if (!response.ok) { const feedback = await responseFeedback(response); setError(`${feedback.title}：${feedback.message}`); return; }
      const { item } = await response.json(); setItems(rows => rows.map(r => r.id === item.id ? item : r)); setEditing(null);
      // Preserve this query's membership and rank while editing its matching keywords.
    } catch { setError("关键词未确认保存，请保留当前输入，稍后重试。"); }
    finally { savingRef.current = false; setSaving(false); }
  }
  function removeMissing(id: string) { setItems(rows => rows.filter(r => r.id !== id)); setMatches(rows => rows.filter(row => row.resource.id !== id)); setSelected(ids => ids.filter(value => value !== id)); if (open === id) { setOpen(null); setEditing(null); } }
  return <>
    {!compact && <div className="file-page-links"><Link className="small-button" href="/admin/resources">上传文件 ↑</Link></div>}
    {!compact && <form className="library-filter library-search" onSubmit={event => { event.preventDefault(); search(input); }}>
      <label>搜索资料<input type="search" value={input} maxLength={1000} placeholder="搜索文件名或关键词" onChange={event => setInput(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault(); }} /></label>
      <button className="button primary" type="submit" disabled={saving}>搜索</button><button className="small-button" type="button" disabled={saving} onClick={() => search("")}>清空</button>
      <span className="search-helper">多个线索用中文或英文逗号分隔</span>
    </form>}
    <p className="result-count" role="status">{query ? "搜索结果" : "全部资料"} · {matches.length} 份</p>
    {selected.length > 0 && <div className="file-selection"><span>已选 {selected.length}/6</span><button type="button" className="small-button" onClick={() => setSelected([])}>取消选择</button><DownloadButton items={items.filter(r => selected.includes(r.id))} onStarted={() => setSelected([])} onMissing={removeMissing}>下载所选 ↓</DownloadButton></div>}
    <div className="resource-list">
      {matches.map(row => {
        const r = items.find(item => item.id === row.resource.id); if (!r) return null;
        const expanded = open === r.id;
        return <article className="resource-row library-row" key={r.id}>
          {!compact && <input className="resource-checkbox" aria-label={`选择 ${r.filename}`} type="checkbox" checked={selected.includes(r.id)} disabled={!selected.includes(r.id) && selected.length >= 6} onChange={event => setSelected(current => event.target.checked ? [...current, r.id] : current.filter(id => id !== r.id))} />}
          <span className={`file-icon ${r.category === "score" ? "score-icon" : ""}`} aria-hidden="true">{r.category === "score" ? "♩" : "▤"}</span>
          <div className="resource-copy"><h3><button type="button" className="resource-toggle" aria-expanded={expanded} aria-controls={`keywords-${r.id}`} onClick={() => { if (!canLeave()) return; setOpen(expanded ? null : r.id); setEditing(null); setError(""); }}>{r.filename} <span aria-hidden="true">{expanded ? "⌃" : "⌄"}</span></button></h3>
            <div className="resource-meta"><span>{r.filename.split(".").at(-1)?.toUpperCase()}</span><span>{(r.bytes / 1024 / 1024).toFixed(2)} MB</span><span>{Number.isFinite(Date.parse(r.updated)) ? new Date(r.updated).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" }) : r.updated}</span></div>
            {row.hits.length > 0 && <p className="file-hits">命中 {row.hits.length} 个线索：{row.hits.map(hit => hit.term).join("、")}</p>}
          </div>
          <div className="resource-actions"><DownloadButton id={r.id} filename={r.filename} onMissing={removeMissing} />
            <DeleteButton resource={r} beforeOpen={() => { if (!canLeave()) return false; setEditing(null); setError(""); return true; }} onDeleted={removeMissing} /></div>
          <section id={`keywords-${r.id}`} className="keyword-panel" hidden={!expanded} aria-label={`${r.filename}的检索关键词`}>
            {expanded && r.source === "website-upload" && <UploadProcessingStatus key={r.documentVersion||r.id} resourceId={r.id} version={r.documentVersion} generation={r.generation} showChannelProbe={showChannelProbe} onResourceChanged={item=>setItems(rows=>rows.map(current=>current.id===item.id?item:current))} />}
            {r.summary && <><h4>文件描述</h4><p>{r.summary}</p></>}
            {!(r.keywordItems || []).length && <p className="muted">暂无检索关键词，点击“＋”可手动添加。</p>}
            <h4>检索关键词</h4><div className="keyword-bubbles">
              {(r.keywordItems || []).map(word => <span className="keyword-bubble" key={word.id}><button type="button" className="keyword-label" disabled={saving} aria-label={`修改关键词 ${word.value}`} onClick={() => { if (!canLeave()) return; setEditing({ resourceId: r.id, word, value: word.value }); setError(""); }}>{word.value}</button><button type="button" className="keyword-remove" disabled={saving} aria-label={`删除关键词 ${word.value}`} onClick={() => { if (canLeave()) { setEditing(null); void save(r.id, null, word); } }}>×</button></span>)}
              <button type="button" className="keyword-add" aria-label="新增检索关键词" disabled={saving} onClick={() => { if (!canLeave()) return; setEditing({ resourceId: r.id, value: "" }); setError(""); }}>+</button>
            </div>
            {editing?.resourceId === r.id && <form className="keyword-editor" onSubmit={event => { event.preventDefault(); void save(r.id, editing.value, editing.word); }}><input ref={keywordInput} aria-label="关键词" maxLength={200} value={editing.value} disabled={saving} onChange={event => setEditing({ ...editing, value: event.target.value })} onKeyDown={event => { if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault(); if (event.key === "Escape" && !saving) { setEditing(null); setError(""); } }} /><button type="submit" className="small-button" disabled={saving}>{saving ? "保存中…" : "确定"}</button><button type="button" className="small-button" disabled={saving} onClick={() => { setEditing(null); setError(""); }}>取消</button></form>}
            {error && expanded && <p role="alert" className="form-error">{error}</p>}
          </section>
        </article>;
      })}
    </div>
    {!matches.length && <div className="empty"><span aria-hidden="true">♪</span><h2>没有找到匹配资料</h2><p>试试完整文件名，或用逗号分开不同线索。</p></div>}
  </>;
}
