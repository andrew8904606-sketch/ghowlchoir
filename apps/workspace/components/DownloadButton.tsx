"use client";
import { useState } from "react";
import FileNotice, { type Notice } from "./FileNotice";
import { fileFeedback, responseFeedback } from "../lib/file-feedback.mjs";
export default function DownloadButton({ id, filename, children = "下载 ↓", className = "small-button" }: { id: string; filename: string; children?: React.ReactNode; className?: string }) {
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState<Notice | null>(null);
  async function download() {
    setBusy(true);
    try {
      const response = await fetch(`/api/resources/${id}/download`, { cache: "no-store" });
      if (!response.ok) { setNotice(await responseFeedback(response)); return; }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob), link = document.createElement("a");
      link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
      // Give the browser time to consume the object URL before releasing it.
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch { setNotice(fileFeedback("UNKNOWN")); }
    finally { setBusy(false); }
  }
  return <><button className={className} disabled={busy} onClick={download}>{busy ? "正在准备…" : children}</button><FileNotice notice={notice} onClose={() => setNotice(null)} /></>;
}
