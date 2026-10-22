"use client";
import { useEffect, useRef, useId } from "react";
export type Notice = { title: string; message: string; requestId?: string; login?: boolean };
export default function FileNotice({ notice, onClose }: { notice: Notice | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId(), messageId = useId();
  useEffect(() => { if (notice && !ref.current?.open) ref.current?.showModal(); }, [notice]);
  if (!notice) return null;
  return <dialog ref={ref} className="file-notice" onCancel={onClose} onClose={onClose} aria-labelledby={titleId} aria-describedby={messageId}>
    {notice && <><span className="eyebrow">资料库 · 温馨提示</span><h2 id={titleId}>{notice.title}</h2><p id={messageId}>{notice.message}</p>
    {notice.requestId && <p className="muted notice-reference">问题编号：{notice.requestId}</p>}
    <div className="notice-actions">{notice.login && <a className="small-button" href="/login">重新登录</a>}<button className="small-button" autoFocus onClick={() => ref.current?.close()}>知道了</button></div></>}
  </dialog>;
}
