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
        href={
          process.env.PUBLIC_SITE_URL ||
          (process.env.NODE_ENV === "production"
            ? "https://www.ghowlchoir.top"
            : "http://127.0.0.1:4173")
        }
      >
        ← 返回中大东团官网
      </a>
      <section className="login-card">
        <div className="login-brand">
          <img src="/assets/icon.png" width="42" height="42" alt="" />
          <span>中大东团</span>
        </div>
        <h1>团内工作区</h1>
        <p className="muted">登录后查找资料、下载文件或上传归档。</p>
        <LoginForm review={reviewEnabled(process.env, h.get("host"))} />
        <p className="login-foot">需要账号或恢复访问，请联系团务管理员。</p>
      </section>
    </main>
  );
}
