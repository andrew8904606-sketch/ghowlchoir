import { headers } from "next/headers";
import { reviewEnabled } from "../../lib/policy.mjs";
import LoginForm from "../../components/LoginForm";
export const dynamic = "force-dynamic";
export default async function Login() {
  const h = await headers();
  return (
    <main className="login-page">
      <a
        className="back-public"
        href={process.env.PUBLIC_SITE_URL || (process.env.NODE_ENV === "production" ? "https://www.ghowlchoir.top" : "http://127.0.0.1:4173")}
      >
        ← 返回中大东团官网
      </a>
      <div className="login-grid">
        <div className="login-story">
          <p className="eyebrow">SYSU EAST CAMPUS CHOIR</p>
          <h1>
            台前的和声，
            <br />
            从幕后的
            <br />
            <span>同心开始。</span>
          </h1>
          <p>
            把每一份认真归档，
            <br />
            把每一段经验传下去。
          </p>
          <span className="login-note">有爱 · 专业 · 传承</span>
          <span className="login-music" aria-hidden="true">
            ♫
          </span>
        </div>
        <section className="login-card">
          <img src="/assets/icon.png" width="52" height="52" alt="东团标志" />
          <p className="eyebrow">FOR OUR TEAM</p>
          <h2>团干工作区</h2>
          <p className="muted">请使用管理员开通的个人账号登录。</p>
          <LoginForm review={reviewEnabled(process.env, h.get("host"))} />
          <p className="login-foot">
            资料按职责授权。需要账号或恢复访问，请联系团务管理员。
          </p>
        </section>
      </div>
    </main>
  );
}
