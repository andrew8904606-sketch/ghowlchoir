"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { WechatCode } from "../lib/wechat-codes";

const empty = { title: "", invite: "", active: true, expires: "" };

function codeStatus(code: WechatCode, now: number) {
  if (!code.active) return "已暂停";
  if (!code.expires) return "已启用 · 未设置失效时间";
  const remaining = Date.parse(code.expires) - now;
  if (remaining <= 0) return "群码已过期";
  if (remaining <= 24 * 60 * 60 * 1000) return "群码 24 小时内过期";
  return "已启用";
}

function localDateTime(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export default function WechatCodes({ initialCodes, initialTime, publicOrigin }: {
  initialCodes: WechatCode[];
  initialTime: number;
  publicOrigin: string;
}) {
  const [codes, setCodes] = useState(initialCodes);
  const [selected, setSelected] = useState("");
  const [createId, setCreateId] = useState("");
  const [form, setForm] = useState(empty);
  const [expiryEdited, setExpiryEdited] = useState(false);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [reading, setReading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [qr, setQr] = useState("");
  const [now, setNow] = useState(initialTime);
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const selectedCode = codes.find((code) => code.id === selected);
  const link = selected ? new URL(`/join/w/${selected}`, publicOrigin).href : "";
  const fileName = selected ? `wechat-${selected}.png` : "";

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let current = true;
    if (link) {
      import("qrcode").then(({ toDataURL }) => toDataURL(link, { width: 768, margin: 4 }))
        .then((image) => { if (current) setQr(image); })
        .catch(() => { if (current) setError("生成二维码失败，请刷新后重试。"); });
    }
    return () => { current = false; };
  }, [link]);

  function edit(code?: WechatCode) {
    if (selected !== (code?.id ?? "")) setQr("");
    setSelected(code?.id ?? "");
    setCreateId("");
    setExpiryEdited(false);
    setForm(code ? { title: code.title, invite: code.invite, active: code.active,
      expires: localDateTime(code.expires) } : empty);
    setMessage("");
    setError("");
  }

  function updateInvite(value: string) {
    setForm((previous) => ({
      ...previous,
      invite: value,
      expires: !selectedCode || expiryEdited ? previous.expires
        : value.trim() === selectedCode.invite ? localDateTime(selectedCode.expires) : "",
    }));
  }

  async function readImage(file: File) {
    setReading(true);
    setMessage("");
    setError("");
    try {
      const { readWechatCodeImage } = await import("../lib/wechat-code-image");
      const result = await readWechatCodeImage(file);
      const invite = result ? new URL(result) : null;
      if (invite?.origin !== "https://weixin.qq.com" || !/^\/g\/[^/]+$/.test(invite.pathname)) {
        throw new Error("没有识别到普通微信群码。请选一张清晰的群码图片，或手动填写邀请链接。");
      }
      updateInvite(invite.href);
      setMessage(selected ? "已识别群邀请链接。请核对失效时间并保存。" : "已识别群邀请链接。");
    } catch (error) {
      setError(error instanceof Error && error.name === "Error" ? error.message : "无法读取图片，请换一张群码图片。");
    } finally {
      setReading(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("save");
    setMessage("");
    setError("");
    try {
      const id = selected || createId || crypto.randomUUID();
      if (!selected) setCreateId(id);
      const response = await fetch("/api/admin/wechat-codes", {
        method: selected ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, id, expires: form.expires ? new Date(form.expires).toISOString() : null }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "无法保存活码，请稍后重试。");
      setCodes((previous) => [result, ...previous.filter((code) => code.id !== id)]);
      edit(result);
      setMessage(selected ? "已保存，原活码网址和二维码可以继续使用。" : "已创建活码，可以下载二维码。");
    } catch (error) {
      setError(error instanceof Error ? error.message : "无法保存活码，请稍后重试。");
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!selectedCode || busy) return;
    setBusy("delete");
    setMessage("");
    setError("");
    try {
      const response = await fetch("/api/admin/wechat-codes", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: selectedCode.id }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.message || "无法删除活码，请稍后重试。");
      }
      deleteDialog.current?.close();
      setCodes((previous) => previous.filter((code) => code.id !== selectedCode.id));
      edit();
      setMessage("活码已删除，原二维码已失效。");
    } catch (error) {
      deleteDialog.current?.close();
      setError(error instanceof Error ? error.message : "无法删除活码，请稍后重试。");
    } finally {
      setBusy(null);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setMessage("已复制活码链接。");
    } catch {
      setMessage("可从下方地址框手动复制活码链接。");
    }
  }

  return (
    <div className="wechat-codes">
      <section className="wechat-code-panel" aria-label="活码列表">
        <div className="wechat-code-panel-heading">
          <h2>已建活码</h2>
          <button className="small-button" type="button" disabled={!!busy || reading} onClick={() => edit()}>新建活码</button>
        </div>
        {codes.length ? (
          <ul className="wechat-code-list">
            {codes.map((code) => (
              <li key={code.id}>
                <button type="button" aria-pressed={selected === code.id} disabled={!!busy || reading} onClick={() => edit(code)}>
                  <strong>{code.title}</strong>
                  <span>{codeStatus(code, now)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="muted">还没有活码。</p>}
      </section>
      <section className="wechat-code-panel" aria-labelledby="wechat-code-editor">
        <h2 id="wechat-code-editor">{selected ? "更新活码" : "新建活码"}</h2>
        <form onSubmit={save}>
          <fieldset className="admin-fields wechat-code-fields" disabled={!!busy || reading}>
            <label className="wide-field">名称
              <input value={form.title} maxLength={80} required onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="例如：秋季招新群" />
            </label>
            <label className="wide-field">微信邀请链接
              <input value={form.invite} type="url" required maxLength={2048} onChange={(event) => updateInvite(event.target.value)} placeholder="https://weixin.qq.com/g/…" />
            </label>
            <label className="wide-field">{selected ? "更换微信群码图片" : "或选择微信群码图片"}
              <input type="file" accept="image/*" onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void readImage(file);
              }} />
            </label>
            <label>群邀请失效时间（可选）
              <input type="datetime-local" value={form.expires} onChange={(event) => {
                setExpiryEdited(true);
                setForm({ ...form, expires: event.target.value });
              }} />
            </label>
            <p className="muted wide-field">
              {selected ? "更换群码后，请按新群码填写失效时间。已发布的活码网址可以继续用。" : "扫码打开网页，再长按页面上的群二维码。"}
            </p>
            <label className="wechat-code-toggle wide-field">
              <input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} />
              启用活码
            </label>
          </fieldset>
          <div className="wechat-code-save">
            <div className="actions">
              <button className="button primary" type="submit" disabled={!!busy || reading}>{busy === "save" ? "保存中…" : selected ? "保存更新" : "创建活码"}</button>
              {selectedCode && (
                <button className="button secondary wechat-code-delete" type="button" disabled={!!busy || reading} onClick={() => deleteDialog.current?.showModal()}>
                  删除活码
                </button>
              )}
            </div>
            {reading && <p role="status">正在识别群码…</p>}
            {message && <p role="status">{message}</p>}
            {error && <p role="alert" className="wechat-code-error">{error}</p>}
          </div>
        </form>
        {link && (
          <section className="wechat-code-share" aria-label="分享活码">
            {qr && <img src={qr} width="144" height="144" alt="固定入口二维码" />}
            <div>
              <h3>固定入口</h3>
              <input aria-label="活码地址" readOnly value={link} onFocus={(event) => event.target.select()} />
              <div className="actions">
                <button type="button" className="small-button" onClick={copyLink}>复制链接</button>
                {qr && <a className="small-button" href={qr} download={fileName}>下载二维码</a>}
              </div>
            </div>
          </section>
        )}
      </section>
      <dialog
        ref={deleteDialog}
        className="file-notice"
        aria-labelledby="wechat-delete-title"
        aria-describedby="wechat-delete-description"
        onCancel={(event) => { if (busy === "delete") event.preventDefault(); }}
      >
        <h2 id="wechat-delete-title">删除这个活码？</h2>
        <p id="wechat-delete-description">删除「{selectedCode?.title}」后，已下载和印刷的活码都会失效。</p>
        <div className="notice-actions">
          <button className="small-button" type="button" autoFocus disabled={!!busy} onClick={() => deleteDialog.current?.close()}>取消</button>
          <button className="button danger-button" type="button" disabled={!!busy} onClick={() => void remove()}>
            {busy === "delete" ? "正在删除…" : "确认删除"}
          </button>
        </div>
      </dialog>
    </div>
  );
}
