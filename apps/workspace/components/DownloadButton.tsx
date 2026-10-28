"use client";
import { useEffect, useRef, useState } from "react";
import FileNotice, { type Notice } from "./FileNotice";
import { fileFeedback, responseFeedback } from "../lib/file-feedback.mjs";
type Item = { id: string; filename: string };
export default function DownloadButton({ id, filename, items, children = "下载 ↓", className = "small-button", onStarted, onMissing }: {
  id?: string; filename?: string; items?: Item[]; children?: React.ReactNode; className?: string;
  onStarted?: () => void; onMissing?: (id: string) => void;
}) {
  const [notice, setNotice] = useState<Notice | null>(null), [status, setStatus] = useState("");
  const frames = useRef(new Map<string, { frame: HTMLIFrameElement; item: Item }>());
  const missing = useRef<string | null>(null);
  const preparing = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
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
    return () => { active.current = false; window.removeEventListener("message", receive); for (const entry of current.values()) entry.frame.remove(); current.clear(); };
  }, []);
  async function download() {
    const batch = items || (id && filename ? [{ id, filename }] : []);
    if (!batch.length || batch.length > 6 || preparing.current) return;
    preparing.current = true; setStatus("正在准备下载…");
    let started = 0;
    await Promise.all(batch.map(async item => {
      const delivery = crypto.randomUUID();
      try {
        const response = await fetch(`/api/resources/${encodeURIComponent(item.id)}/download?delivery=${delivery}&authorize=1`);
        if (!active.current) return;
        if (!response.ok) {
          const code = (await response.clone().json().catch(() => ({}))).code;
          const feedback = await responseFeedback(response);
          setNotice({ ...feedback, message: `${item.filename}：${feedback.message}` });
          if (code === "SOURCE_NOT_FOUND") missing.current = item.id;
          return;
        }
        const ticket = await response.json(), target = new URL(ticket.url, location.origin);
        if (!active.current) return;
        if (target.origin !== location.origin && (target.protocol !== "https:" || !/^[a-z0-9-]+\.cos\.[a-z0-9-]+\.myqcloud\.com$/.test(target.hostname))) throw new Error();
        const frame = document.createElement("iframe");
        frame.hidden = true; frame.title = `下载 ${item.filename}`; frame.src = target.href;
        frames.current.set(delivery, { frame, item }); document.body.append(frame); started++;
      } catch {
        if (!active.current) return;
        const feedback = fileFeedback("COS_UNAVAILABLE"); setNotice({ ...feedback, message: `${item.filename}：${feedback.message}` });
      }
    }));
    preparing.current = false;
    if (!active.current) return;
    setStatus(started ? "已发起下载" : "下载未完成");
    if (started) onStarted?.();
  }
  return <><button type="button" className={className} disabled={!!items && !items.length} onClick={download}>{children}</button>
    {status && <span className="download-status" role="status">{status}</span>}
    <FileNotice notice={notice} onClose={() => { setNotice(null); if (missing.current) onMissing?.(missing.current); missing.current = null; }} />
  </>;
}
