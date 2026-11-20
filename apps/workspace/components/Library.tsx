"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Icon from "./Icon";
import type { Resource } from "../lib/resources";
import { searchResources } from "../lib/library-search.mjs";
import { responseFeedback } from "../lib/file-feedback.mjs";
import DownloadButton from "./DownloadButton";
import DeleteButton from "./DeleteButton";
import SummaryEditor from "./SummaryEditor";
import BatchRefresh from "./BatchRefresh";
type Match = ReturnType<typeof searchResources<Resource>>[number];
type LibraryPage = { items: Resource[]; hits: Match["hits"][]; total: number; query: string; file?: string; next?: string | null; reset?: boolean };

type Word = NonNullable<Resource["keywordItems"]>[number];
export default function Library({
  resources,
  scores = false,
  compact = false,
  category,
  paginated = false,
}: {
  resources: Resource[];
  category?: Resource["category"];
  paginated?: boolean;
  scores?: boolean;
  compact?: boolean;
}) {
  const [items, setItems] = useState(resources),
    [input, setInput] = useState(""),
    [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null),
    [editing, setEditing] = useState<{
      resourceId: string;
      word?: Word;
      value: string;
    } | null>(null);
  const [saving, setSaving] = useState(false),
    [error, setError] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [refreshItems,setRefreshItems]=useState<Resource[]|null>(null);
  const [summaryDirty,setSummaryDirty]=useState(false),[summaryBusy,setSummaryBusy]=useState(false),[summaryEpoch,setSummaryEpoch]=useState(0);
  const baseline = useMemo(
    () => items.filter((r) => !scores || r.category === "score"),
    [items, scores],
  );
  const itemById = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items],
  );
  const [matches, setMatches] = useState(() =>
    searchResources(
      resources.filter((r) => !scores || r.category === "score"),
      "",
    ),
  );
  const [total, setTotal] = useState(resources.length);
  const [next, setNext] = useState<string | null>(null);
  const failedRequest = useRef<(() => Promise<void>) | null>(null);
  const [listBusy, setListBusy] = useState(paginated);
  const [listError, setListError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [detailRetry, retryDetail] = useState(0);
  const [details, setDetails] = useState<Record<string, Resource>>({});
  const request = useRef<AbortController | null>(null);
  const openItem = open && details[open];
  async function loadPage(
    value: string,
    options: { file?: string; selection?: boolean; after?: string } = {},
  ) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setListBusy(true);
    setListError("");
    failedRequest.current = null;
    const params = new URLSearchParams({ view: "cards", q: value });
    if (options.after) params.set("after", options.after);
    if (category) params.set("category", category);
    if (options.file) params.set("file", options.file);
    if (options.selection) params.set("selection", "all");
    try {
      const response = await fetch(`/api/resources?${params}`, { signal: controller.signal });
      if (response.status === 401 && !controller.signal.aborted) {
        window.location.assign("/login");
        return;
      }
      if (!response.ok) throw new Error("LIST_UNAVAILABLE");
      const result: LibraryPage = await response.json();
      if (controller.signal.aborted) return;
      if (options.selection) {
        setItems(rows => {
          const merged = new Map(rows.map(row => [row.id, row]));
          for (const row of result.items) if (!merged.has(row.id)) merged.set(row.id, row);
          return [...merged.values()];
        });
        setSelected(result.items.map(row => row.id));
        return;
      }
      const replace = !options.after || result.reset;
      setItems(rows => {
        if (replace) return result.items;
        const merged = new Map(rows.map(row => [row.id, row]));
        for (const row of result.items) merged.set(row.id, row);
        return [...merged.values()];
      });
      const incoming = result.items.map((resource, order) => ({ resource, order, hits: result.hits[order] }));
      setMatches(rows => replace ? incoming : [
        ...rows,
        ...incoming.filter(row => !rows.some(old => old.resource.id === row.resource.id)),
      ]);
      setTotal(result.total);
      setNext(result.next ?? null);
      if (result.reset) setSelected([]);
      if (options.file) {
        setInput(result.query);
        setQuery(result.query);
        if (result.file) setOpen(result.file);
      }
    } catch {
      if (!controller.signal.aborted) {
        failedRequest.current = () => loadPage(value, options);
        setListError("资料加载失败，请重试。");
      }
    } finally {
      if (!controller.signal.aborted) setListBusy(false);
    }
  }
  useEffect(() => {
    if (!open || openItem) return;
    const controller = new AbortController();
    setDetailError("");
    void fetch(`/api/resources/${encodeURIComponent(open)}`, { signal: controller.signal })
      .then(async response => {
        if (response.status === 401 && !controller.signal.aborted) {
          window.location.assign("/login");
          return;
        }
        if (!response.ok) throw new Error("DETAIL_UNAVAILABLE");
        const { item } = await response.json() as { item: Resource };
        if (!controller.signal.aborted) setDetails(current => ({ ...current, [item.id]: item }));
      })
      .catch(() => {
        if (!controller.signal.aborted) setDetailError("详情加载失败，请重试。");
      });
    return () => controller.abort();
  }, [open, openItem, detailRetry]);
  function updateItem(item: Resource) {
    setItems(rows => rows.map(row => row.id === item.id ? item : row));
    setDetails(current => ({ ...current, [item.id]: item }));
  }
  const keywordInput = useRef<HTMLInputElement>(null),
    savingRef = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function dismiss(event: PointerEvent) {
      listRef.current
        ?.querySelectorAll<HTMLDetailsElement>(".row-menu[open]")
        .forEach((menu) => {
          if (!menu.contains(event.target as Node)) menu.open = false;
        });
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const target = params.get("file");
    if (paginated) {
      const initialQuery = params.get("q") || "";
      setInput(initialQuery);
      setQuery(initialQuery);
      void loadPage(initialQuery, { file: target ?? undefined });
      return () => request.current?.abort();
    }
    const found = resources.find((r) => r.id === target);
    const initialQuery =
      found?.filename ?? new URLSearchParams(window.location.search).get("q");
    if (found) setOpen(found.id);
    if (initialQuery) {
      setInput(initialQuery);
      setQuery(initialQuery);
      setMatches(
        searchResources(
          resources.filter((r) => !scores || r.category === "score"),
          initialQuery,
        ),
      );
    }
  }, [resources, paginated, category]);
  useEffect(() => {
    if (editing) keywordInput.current?.focus();
  }, [editing?.resourceId, editing?.word?.id]);
  function canLeave() {
    if(summaryBusy)return false;
    if(summaryDirty){if(!window.confirm("放弃这份摘要尚未保存的修改吗？"))return false;setSummaryDirty(false);setSummaryEpoch(value=>value+1);}
    return (
      !savingRef.current &&
      (!editing || window.confirm("放弃这条关键词尚未提交的修改吗？"))
    );
  }
  function search(value: string) {
    if (!canLeave()) return;
    setEditing(null);
    setError("");
    setQuery(value);
    setInput(value);
    setSelected([]);
    if (paginated) {
      setOpen(null);
      setDetails({});
      setMatches([]);
      setTotal(0);
      setNext(null);
      void loadPage(value);
    } else setMatches(searchResources(baseline, value));
  }
  async function save(resourceId: string, value: string | null, word?: Word) {
    if (savingRef.current) return;
    if (value !== null && !value.trim()) {
      setError("请输入关键词。");
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/resources/${resourceId}/keywords`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: word?.id, revision: word?.revision, value }),
      });
      if (!response.ok) {
        const feedback = await responseFeedback(response);
        setError(`${feedback.title}：${feedback.message}`);
        return;
      }
      const { item } = await response.json();
      updateItem(item);
      setEditing(null);
      // Preserve this query's membership and rank while editing its matching keywords.
    } catch {
      setError("关键词未确认保存，请保留当前输入，稍后重试。");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }
  function removeMissing(id: string) {
    setItems((rows) => rows.filter((r) => r.id !== id));
    setMatches((rows) => rows.filter((row) => row.resource.id !== id));
    setSelected((ids) => ids.filter((value) => value !== id));
    setTotal(count => Math.max(0, count - 1));
    if (open === id) {
      setOpen(null);
      setEditing(null);
    }
  }
  return (
    <>
      {!compact && (
        <>
          <form
            className="library-search"
            onSubmit={(event) => {
              event.preventDefault();
              search(input);
            }}
          >
            <div className="search-field">
              <Icon name="search" />
              <input
                type="search"
                aria-label="搜索资料"
                value={input}
                maxLength={1000}
                placeholder="搜索文件名或关键词"
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && event.nativeEvent.isComposing)
                    event.preventDefault();
                }}
              />
            </div>
            <button className="button primary" type="submit" disabled={saving}>
              搜索
            </button>
          </form>
          <div className="search-helper">
            <span>多个关键词可用逗号分隔</span>
            {(input || query) && (
              <button
                className="text-button"
                type="button"
                disabled={saving}
                onClick={() => search("")}
              >
                清空搜索
              </button>
            )}
          </div>
        </>
      )}
      {!compact && (
        <div
          className={`library-toolbar ${selected.length ? "has-selection" : ""}`}
        >
          <div>
            <p className="result-count" role="status">
              {listBusy && !matches.length ? "正在加载资料…" : selected.length
                ? `已选 ${selected.length} 项`
                : `${query ? "搜索结果" : "全部资料"} · ${paginated ? total : matches.length} 份`}
            </p>
            {!selected.length && <span className="selection-hint">更新任务自动排队；批量下载最多6份</span>}
            <button type="button" className="text-button select-results" disabled={listBusy || !matches.length}
              onClick={() => {
                if (!canLeave()) return;
                if (paginated && matches.length < total) void loadPage(query, { selection: true });
                else setSelected(matches.map(row => row.resource.id));
              }}>{selected.length ? "全选结果" : "选择当前全部结果"}</button>
          </div>
          {selected.length > 0 && (
            <div className="selection-actions">
              <button type="button" className="small-button" disabled={!!refreshItems} onClick={()=>{if(canLeave())setRefreshItems(items.filter(item=>selected.includes(item.id)));}}>更新所选检索信息</button>
              <button
                type="button"
                className="text-button"
                onClick={() => setSelected([])}
              >
                取消选择
              </button>
              {selected.length<=6&&<DownloadButton
                items={items.filter((r) => selected.includes(r.id))}
                onStarted={() => setSelected([])}
                onMissing={removeMissing}
                className="button primary"
              >
                下载所选 ↓
              </DownloadButton>}
            </div>
          )}
        </div>
      )}
      {refreshItems&&<BatchRefresh resources={refreshItems} onClose={()=>setRefreshItems(null)} onUpdated={updateItem}/>}
      <div
        ref={listRef}
        className={`resource-list ${compact ? "compact-list" : ""}`}
      >
        {matches.length > 0 && (
          <div className="list-heading" aria-hidden="true">
            {!compact && <span />}
            <span />
            <span>文件名称</span>
            <span>大小</span>
            <span>更新日期</span>
            <span>操作</span>
          </div>
        )}
        {matches.map((row) => {
          const r = itemById.get(row.resource.id);
          if (!r) return null;
          const expanded = open === r.id;
          const detail = expanded ? details[r.id] : undefined;
          return (
            <article className="resource-row library-row" key={r.id}>
              {!compact && (
                <input
                  className="resource-checkbox"
                  aria-label={`选择 ${r.filename}`}
                  type="checkbox"
                  checked={selected.includes(r.id)}
                  onChange={(event) =>
                    setSelected((current) =>
                      event.target.checked
                        ? [...current, r.id]
                        : current.filter((id) => id !== r.id),
                    )
                  }
                />
              )}
              <span
                className="file-icon"
                data-format={r.filename.split(".").at(-1)?.toLowerCase()}
                aria-hidden="true"
              >
                <Icon name={r.category === "score" ? "music" : "files"} />
                <small>
                  {r.filename.split(".").at(-1)?.toUpperCase().slice(0, 5)}
                </small>
              </span>
              <div className="resource-copy">
                <h3>{r.filename}</h3>
                {r.summary && <p className="resource-summary">{r.summary}</p>}
                {r.summaryReviewRequired&&<p className="summary-review-note">联网整理 · 需要人工复核</p>}
                {r.archiveOrigin&&<p className="muted archive-path">来自 {r.archiveOrigin.archive}：{r.archiveOrigin.path}</p>}
                <div className="resource-meta">
                  <span>
                    {Number.isFinite(Date.parse(r.updated))
                      ? new Date(r.updated).toLocaleDateString("zh-CN", {
                          timeZone: "Asia/Shanghai",
                        })
                      : r.updated}
                  </span>
                  <span>{(r.bytes / 1024 / 1024).toFixed(2)} MB</span>
                </div>
                {row.hits.length > 0 && (
                  <p className="file-hits">
                    命中 {row.hits.length} 个线索：
                    {row.hits.map((hit) => hit.term).join("、")}
                  </p>
                )}
              </div>
              <span className="resource-size">
                {(r.bytes / 1024 / 1024).toFixed(2)} MB
              </span>
              <time
                className="resource-date"
                dateTime={
                  Number.isFinite(Date.parse(r.updated)) ? r.updated : undefined
                }
              >
                {Number.isFinite(Date.parse(r.updated))
                  ? new Date(r.updated).toLocaleDateString("zh-CN", {
                      timeZone: "Asia/Shanghai",
                    })
                  : r.updated}
              </time>
              <div className="resource-actions">
                <DownloadButton
                  id={r.id}
                  filename={r.filename}
                  onMissing={removeMissing}
                  className="text-button download-button"
                />
                <button
                  type="button"
                  className="text-button detail-toggle"
                  aria-label={`${expanded ? "收起" : "查看"}详情 ${r.filename}`}
                  aria-expanded={expanded}
                  aria-controls={`keywords-${r.id}`}
                  onClick={() => {
                    if (!canLeave()) return;
                    setOpen(expanded ? null : r.id);
                    setEditing(null);
                    setError("");
                  }}
                >
                  详情
                  <Icon name="chevron" />
                </button>
                <DeleteButton
                  resource={r}
                  beforeOpen={() => {
                    if (!canLeave()) return false;
                    setEditing(null);
                    setError("");
                    return true;
                  }}
                  onDeleted={removeMissing}
                />
              </div>
              <section
                id={`keywords-${r.id}`}
                className="keyword-panel"
                hidden={!expanded}
                aria-label={`${r.filename}的检索关键词`}
              >
                {expanded && !detail && (
                  detailError
                    ? <p role="alert">{detailError} <button type="button" className="text-button" onClick={() => retryDetail(value => value + 1)}>重试</button></p>
                    : <p role="status" className="muted">正在加载详情…</p>
                )}
                {detail && <>
                <SummaryEditor key={`${r.id}:${summaryEpoch}`} resource={detail} onDirtyChange={setSummaryDirty} onBusyChange={setSummaryBusy}
                  onSaved={updateItem}/>
                <h4>检索关键词</h4>
                {!(detail.keywordItems || []).length && (
                  <p className="muted">暂无关键词，可点击“＋ 添加”补充。</p>
                )}
                <div className="keyword-bubbles">
                  {(detail.keywordItems || []).map((word) => (
                    <span className="keyword-bubble" key={word.id}>
                      <button
                        type="button"
                        className="keyword-label"
                        disabled={saving}
                        aria-label={`修改关键词 ${word.value}`}
                        onClick={() => {
                          if (!canLeave()) return;
                          setEditing({
                            resourceId: r.id,
                            word,
                            value: word.value,
                          });
                          setError("");
                        }}
                      >
                        {word.value}
                      </button>
                      <button
                        type="button"
                        className="keyword-remove"
                        disabled={saving}
                        aria-label={`删除关键词 ${word.value}`}
                        onClick={() => {
                          if (canLeave()) {
                            setEditing(null);
                            void save(r.id, null, word);
                          }
                        }}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  <button
                    type="button"
                    className="keyword-add"
                    aria-label="新增检索关键词"
                    disabled={saving}
                    onClick={() => {
                      if (!canLeave()) return;
                      setEditing({ resourceId: r.id, value: "" });
                      setError("");
                    }}
                  >
                    ＋ 添加
                  </button>
                </div>
                {editing?.resourceId === r.id && (
                  <form
                    className="keyword-editor"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void save(r.id, editing.value, editing.word);
                    }}
                  >
                    <input
                      ref={keywordInput}
                      aria-label="关键词"
                      maxLength={200}
                      value={editing.value}
                      disabled={saving}
                      onChange={(event) =>
                        setEditing({ ...editing, value: event.target.value })
                      }
                      onKeyDown={(event) => {
                        if (
                          event.key === "Enter" &&
                          event.nativeEvent.isComposing
                        )
                          event.preventDefault();
                        if (event.key === "Escape" && !saving) {
                          setEditing(null);
                          setError("");
                        }
                      }}
                    />
                    <button
                      type="submit"
                      className="small-button"
                      disabled={saving}
                    >
                      {saving ? "保存中…" : "确定"}
                    </button>
                    <button
                      type="button"
                      className="small-button"
                      disabled={saving}
                      onClick={() => {
                        setEditing(null);
                        setError("");
                      }}
                    >
                      取消
                    </button>
                  </form>
                )}
                {error && expanded && (
                  <p role="alert" className="form-error">
                    {error}
                  </p>
                )}
                </>}
              </section>
            </article>
          );
        })}
      </div>
      {listError && (
        <p role="alert">{listError} <button type="button" className="text-button" onClick={() => void failedRequest.current?.()}>重试</button></p>
      )}
      {paginated && next && (
        <button type="button" className="button secondary" disabled={listBusy} onClick={() => void loadPage(query, { after: next })}>
          {listBusy ? "加载中…" : "加载更多资料"}
        </button>
      )}
      {!matches.length && !listBusy && !listError && (
        <div className="empty">
          <Icon name={query ? "search" : "files"} />
          <h2>
            {query
              ? "没有找到匹配资料"
              : scores
                ? "还没有曲谱资料"
                : "还没有归档资料"}
          </h2>
          <p>
            {query
              ? "试试文件名中的完整词语，或用逗号分开不同线索。"
              : "上传文件后，即可在这里查找和下载。"}
          </p>
          <div className="actions">
            {query ? (
              <button
                className="button secondary"
                type="button"
                onClick={() => search("")}
              >
                查看全部资料
              </button>
            ) : (
              <a className="button primary" href="/admin/resources">
                上传文件
              </a>
            )}
          </div>
        </div>
      )}
    </>
  );
}
