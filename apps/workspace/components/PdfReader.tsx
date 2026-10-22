"use client";
import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import DownloadButton from "./DownloadButton";
import { responseFeedback } from "../lib/file-feedback.mjs";
export default function PdfReader({
  id,
  title,
  filename,
}: {
  id: string;
  title: string;
  filename?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    wrap = useRef<HTMLDivElement>(null),
    pdf = useRef<PDFDocumentProxy | null>(null),
    render = useRef<RenderTask | null>(null);
  const [page, setPage] = useState(1),
    [pages, setPages] = useState(0),
    [zoom, setZoom] = useState(1),
    [error, setError] = useState(""),
    [loaded, setLoaded] = useState(false),
    [width, setWidth] = useState(600),
    [busy, setBusy] = useState(true);
  useEffect(() => {
    const observer = new ResizeObserver((entries) =>
      setWidth(Math.max(200, entries[0].contentRect.width - 32)),
    );
    if (wrap.current) observer.observe(wrap.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    let cancelled = false;
    let task: import("pdfjs-dist").PDFDocumentLoadingTask | undefined;
    const controller = new AbortController();
    let failureMessage = "";
    setError("");
    setBusy(true);
    (async () => {
      try {
        const engine = await import("pdfjs-dist");
        engine.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        const response = await fetch(`/api/resources/${id}/preview`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) {
          const notice = await responseFeedback(response);
          failureMessage = notice.title + "。" + notice.message + (notice.requestId ? " 问题编号：" + notice.requestId : "");
          throw new Error("PREVIEW_REQUEST_FAILED");
        }
        task = engine.getDocument({
          data: new Uint8Array(await response.arrayBuffer()),
          withCredentials: true,
          disableRange: true,
          disableStream: true,
          isEvalSupported: false,
          cMapUrl: "/pdf-cmaps/",
          cMapPacked: true,
          standardFontDataUrl: "/pdf-fonts/",
        });
        const document = await task.promise;
        if (cancelled) {
          await document.destroy();
          return;
        }
        if (document.numPages > 200) {
          await document.destroy();
          throw new Error("TOO_MANY_PAGES");
        }
        pdf.current = document;
        setPages(document.numPages);
        setLoaded(true);
      } catch {
        if (!cancelled) {
          setError(
            failureMessage || "暂时无法预览，请返回详情重试，或联系管理员核对文件格式。",
          );
          setBusy(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
      render.current?.cancel();
      task?.destroy();
      pdf.current = null;
    };
  }, [id]);
  useEffect(() => {
    if (!loaded || !pdf.current || !canvas.current) return;
    let cancelled = false;
    setBusy(true);
    (async () => {
      try {
        render.current?.cancel();
        if (render.current) await render.current.promise.catch(() => {});
        const p = await pdf.current!.getPage(page);
        if (cancelled) return;
        const base = p.getViewport({ scale: 1 });
        const scale = (width / base.width) * zoom;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = p.getViewport({ scale: scale * ratio });
        const el = canvas.current!;
        el.width = viewport.width;
        el.height = viewport.height;
        el.style.width = `${viewport.width / ratio}px`;
        el.style.height = `${viewport.height / ratio}px`;
        const task = p.render({
          canvas: el,
          canvasContext: el.getContext("2d")!,
          viewport,
        });
        render.current = task;
        await task.promise;
        const text = await p.getTextContent();
        if (!cancelled) {
          const target = document.getElementById("pdf-accessible-text");
          if (target)
            target.textContent = text.items
              .map((t) => ("str" in t ? t.str : ""))
              .join(" ");
          setBusy(false);
        }
      } catch (e) {
        if (!cancelled && (e as Error).name !== "RenderingCancelledException") {
          setError("这一页暂时无法显示，请返回后重试。");
          setBusy(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      render.current?.cancel();
    };
  }, [loaded, page, zoom, width]);
  // File bytes are held only in this tab. Navigating away destroys the document.
  return (
    <div className="reader">
      <div className="reader-toolbar">
        <div>
          <button
            aria-label="上一页"
            disabled={page <= 1 || busy}
            onClick={() => setPage((p) => p - 1)}
          >
            ←
          </button>
          <span aria-live="polite">
            {page} / {pages || "—"}
          </span>
          <button
            aria-label="下一页"
            disabled={page >= pages || busy}
            onClick={() => setPage((p) => p + 1)}
          >
            →
          </button>
        </div>
        <div>
          <button
            aria-label="缩小"
            onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
          >
            −
          </button>
          <span>{Math.round(zoom * 100)}%</span>
          <button
            aria-label="放大"
            onClick={() => setZoom((z) => Math.min(2, z + 0.25))}
          >
            ＋
          </button>
          <button onClick={() => setZoom(1)}>适应宽度</button>
        </div>
        <DownloadButton id={id} filename={filename || title + ".pdf"}>下载原件 ↓</DownloadButton>
      </div>
      {busy && !error && (
        <p className="reader-status" role="status">
          正在准备第 {page} 页…
        </p>
      )}
      {error && (
        <p className="reader-error" role="alert">
          {error}
        </p>
      )}
      <div className="pdf-surface" ref={wrap}>
        <canvas ref={canvas} aria-label={`${title}，第${page}页`} />
      </div>
      <details className="text-alternative">
        <summary>本页文字（辅助阅读）</summary>
        <p id="pdf-accessible-text">暂无可提取文字。扫描文件可能没有文字层。</p>
      </details>
    </div>
  );
}
