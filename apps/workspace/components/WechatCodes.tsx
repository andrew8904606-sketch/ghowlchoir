"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { WechatCode } from "../lib/wechat-codes";

const modes = { redirect: "直接跳转", display: "网页展示群码" } as const;
const empty = { title: "", invite: "", mode: "redirect" as WechatCode["mode"], active: true, expires: "" };

function localDateTime(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export default function WechatCodes({ initialCodes, publicOrigin }: {
  initialCodes: WechatCode[];
  publicOrigin: string;
}) {
  const [codes, setCodes] = useState(initialCodes);
  const [selected, setSelected] = useState("");
  const [createId, setCreateId] = useState("");
  const [form, setForm] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [qr, setQr] = useState("");
  const link = selected ? new URL(`/join/w/${selected}`, publicOrigin).href : "";
  const fileName = selected ? `wechat-${selected}.png` : "";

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
    setForm(code ? { title: code.title, invite: code.invite, mode: code.mode, active: code.active,
      expires: localDateTime(code.expires) } : empty);
    setMessage("");
    setError("");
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
      setForm((previous) => ({ ...previous, invite: invite.href }));
      setMessage("已识别群邀请链接。");
    } catch (error) {
      setError(error instanceof Error && error.name === "Error" ? error.message : "无法读取图片，请换一张群码图片。");
    } finally {
      setReading(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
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
      setBusy(false);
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
          <button className="small-button" type="button" disabled={busy || reading} onClick={() => edit()}>新建活码</button>
        </div>
        {codes.length ? (
          <ul className="wechat-code-list">
            {codes.map((code) => (
              <li key={code.id}>
                <button type="button" aria-pressed={selected === code.id} disabled={busy || reading} onClick={() => edit(code)}>
                  <strong>{code.title}</strong>
                  <span>{modes[code.mode]} · {code.active ? "已启用" : "已暂停"}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="muted">还没有活码。</p>}
      </section>
      <section className="wechat-code-panel" aria-labelledby="wechat-code-editor">
        <h2 id="wechat-code-editor">{selected ? "编辑活码" : "新建活码"}</h2>
        <form onSubmit={save}>
          <fieldset className="admin-fields wechat-code-fields" disabled={busy || reading}>
            <label className="wide-field">名称
              <input value={form.title} maxLength={80} required onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="例如：秋季招新群" />
            </label>
            <label className="wide-field">微信邀请链接
              <input value={form.invite} type="url" required maxLength={2048} onChange={(event) => setForm({ ...form, invite: event.target.value })} placeholder="https://weixin.qq.com/g/…" />
            </label>
            <label className="wide-field">或选择微信群码图片
              <input type="file" accept="image/*" onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void readImage(file);
              }} />
            </label>
            <label>打开方式
              <select value={form.mode} onChange={(event) => setForm({ ...form, mode: event.target.value === "display" ? "display" : "redirect" })}>
                <option value="redirect">直接跳转（待微信实测）</option>
                <option value="display">网页展示群码</option>
              </select>
            </label>
            <label>群邀请失效时间（可选）
              <input type="datetime-local" value={form.expires} onChange={(event) => setForm({ ...form, expires: event.target.value })} />
            </label>
            <p className="muted wide-field">
              {form.mode === "redirect" ? "扫码后直接跳到微信邀请链接。请用未入群的微信号验证是否出现「加入群聊」。" : "扫码打开网页，再长按页面上的群二维码。"}
            </p>
            <label className="wechat-code-toggle wide-field">
              <input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} />
              启用活码
            </label>
          </fieldset>
          <div className="wechat-code-save">
            <button className="button primary" type="submit" disabled={busy || reading}>{busy ? "保存中…" : selected ? "保存修改" : "创建活码"}</button>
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
    </div>
  );
}
