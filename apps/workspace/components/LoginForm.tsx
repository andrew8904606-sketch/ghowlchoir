"use client";
import { useState } from "react";
export default function LoginForm({ review }: { review: boolean }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function login(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const data = new FormData(e.currentTarget);
    try {
      const response = await fetch("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: data.get("email"),
          password: data.get("password"),
          code: data.get("code"),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(
          result.code === "SERVICE_UNAVAILABLE"
            ? "正式账号服务尚未配置。请联系团务管理员。"
            : "登录未成功，请核对账号、密码或验证码。",
        );
        return;
      }
      window.location.href = "/";
    } catch {
      setError("暂时无法连接，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }
  async function startReview() {
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/review", { method: "POST" });
      if (r.ok) window.location.href = "/";
      else setError("本地审查入口不可用。");
    } catch {
      setError("无法进入本地示例。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <form onSubmit={login}>
        <>
          <label>
            邮箱
            <input
              type="email"
              name="email"
              autoComplete="username"
              required
              placeholder="你的团干账号邮箱"
            />
          </label>
          <label>
            密码
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              required
              placeholder="输入个人账号密码"
            />
          </label>
          <label>
            验证器代码
            <input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              pattern="[0-9]{6}"
              maxLength={6}
            />
          </label>
        </>
        <p role="alert" className="form-error">
          {error}
        </p>
        <button disabled={busy} className="button primary" type="submit">
          {busy ? "正在处理…" : "登录工作区 →"}
        </button>
      </form>
      {review && (
        <div className="review-entry">
          <b>本地审查模式</b>
          <p>
            仅含示例资料，不连接坚果云。
            <br />
            这个入口不会在生产环境出现。
          </p>
          <button
            className="button secondary"
            onClick={startReview}
            disabled={busy}
          >
            以示例团干身份体验 ↗
          </button>
        </div>
      )}
    </>
  );
}
