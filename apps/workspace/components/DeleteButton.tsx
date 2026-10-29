"use client";
import { useEffect, useId, useRef, useState } from "react";
import FileNotice, { type Notice } from "./FileNotice";
import { responseFeedback } from "../lib/file-feedback.mjs";
import type { Resource } from "../lib/resources";
import Icon from "./Icon";

export default function DeleteButton({
  resource,
  beforeOpen,
  onDeleted,
}: {
  resource: Resource;
  beforeOpen: () => boolean;
  onDeleted: (id: string) => void;
}) {
  const [confirming, setConfirming] = useState(false),
    [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const dialog = useRef<HTMLDialogElement>(null),
    inFlight = useRef(false);
  const menu = useRef<HTMLDetailsElement>(null);
  const titleId = useId(),
    descriptionId = useId();
  useEffect(() => {
    if (confirming && !dialog.current?.open) dialog.current?.showModal();
  }, [confirming]);
  function close() {
    if (!inFlight.current) {
      dialog.current?.close();
      setConfirming(false);
    }
  }
  async function remove() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const response = await fetch("/api/admin/resources", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: resource.id, revision: resource.updated }),
      });
      if (!response.ok) {
        const feedback = await responseFeedback(response);
        dialog.current?.close();
        setConfirming(false);
        setNotice({
          ...feedback,
          message: `${resource.filename}：${feedback.message}`,
        });
        return;
      }
      dialog.current?.close();
      setConfirming(false);
      onDeleted(resource.id);
    } catch {
      dialog.current?.close();
      setConfirming(false);
      setNotice({
        title: "删除结果尚未确认",
        message:
          "网络连接中断，资料记录暂时保留。请刷新列表核对结果后，再决定是否重试。",
      });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <details
        ref={menu}
        className="row-menu"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.currentTarget.open = false;
            event.currentTarget.querySelector("summary")?.focus();
          }
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node))
            event.currentTarget.open = false;
        }}
      >
        <summary aria-label={`更多操作 ${resource.filename}`}>
          <Icon name="more" />
        </summary>
        <div className="row-menu-content">
          <button
            type="button"
            className="small-button delete-file-button"
            aria-label={`删除文件 ${resource.filename}`}
            disabled={busy}
            onClick={() => {
              if (beforeOpen()) {
                if (menu.current) {
                  menu.current.open = false;
                  menu.current.querySelector("summary")?.focus();
                }
                setConfirming(true);
              }
            }}
          >
            删除文件
          </button>
        </div>
      </details>
      {confirming && (
        <dialog
          ref={dialog}
          className="file-notice"
          aria-labelledby={titleId}
          aria-describedby={descriptionId}
          onCancel={(event) => {
            event.preventDefault();
            close();
          }}
        >
          <span className="eyebrow">资料库</span>
          <h2 id={titleId}>删除这份资料？</h2>
          <p id={descriptionId}>
            “{resource.filename}”的文件原件和检索记录将被删除，此操作不可撤销。
          </p>
          <div className="notice-actions">
            <button
              type="button"
              className="small-button"
              autoFocus
              disabled={busy}
              onClick={close}
            >
              取消
            </button>
            <button
              type="button"
              className="button danger-button"
              disabled={busy}
              onClick={() => void remove()}
            >
              {busy ? "正在删除…" : "确认删除"}
            </button>
          </div>
        </dialog>
      )}
      <FileNotice notice={notice} onClose={() => setNotice(null)} />
    </>
  );
}
