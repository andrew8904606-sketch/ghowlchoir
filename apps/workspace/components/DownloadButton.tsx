"use client";
import { useEffect, useRef, useState } from "react";
import FileNotice, { type Notice } from "./FileNotice";
import { fileFeedback } from "../lib/file-feedback.mjs";
type Item = { id: string; filename: string };
export default function DownloadButton({ id, filename, items, children = "下载 ↓", className = "small-button", onStarted, onMissing }: {
  id?: string; filename?: string; items?: Item[]; children?: React.ReactNode; className?: string;
  onStarted?: () => void; onMissing?: (id: string) => void;
}) {
  const [notice, setNotice] = useState<Notice | null>(null), [status, setStatus] = useState("");
  const frames = useRef(new Map<string, { frame: HTMLIFrameElement; item: Item }>());
  const missing = useRef<string | null>(null);
  useEffect(() => {
    const current = frames.current;
    function receive(event: MessageEvent) {
      if (event.origin !== window.location.origin || event.data?.type !== "choir-download-error") return;
      const entry = current.get(event.data.delivery);
      if (!entry || event.source !== entry.frame.contentWindow) return;
      const feedback = fileFeedback(event.data.code, event.data.requestId);
      setNotice({ ...feedback, message: `${entry.item.filename}：${feedback.message}` });
      setStatus("下载未完成");
      if (event.data.code === "SOURCE_NOT_FOUND") missing.current = entry.item.id;
      entry.frame.remove(); current.delete(event.data.delivery);
    }
    window.addEventListener("message", receive);
    return () => { window.removeEventListener("message", receive); for (const entry of current.values()) entry.frame.remove(); current.clear(); };
  }, []);
  function download() {
    const batch = items || (id && filename ? [{ id, filename }] : []);
    if (!batch.length || batch.length > 6) return;
    for (const item of batch) {
      const delivery = crypto.randomUUID();
      const frame = document.createElement("iframe");
      frame.hidden = true; frame.title = `下载 ${item.filename}`;
      frame.src = `/api/resources/${encodeURIComponent(item.id)}/download?delivery=${delivery}`;
      frames.current.set(delivery, { frame, item }); document.body.append(frame);
    }
    setStatus("已发起下载"); onStarted?.();
  }
  return <><button type="button" className={className} disabled={!!items && !items.length} onClick={download}>{children}</button>
    {status && <span className="download-status" role="status">{status}</span>}
    <FileNotice notice={notice} onClose={() => { setNotice(null); if (missing.current) onMissing?.(missing.current); missing.current = null; }} />
  </>;
}
