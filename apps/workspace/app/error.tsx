"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="standalone-error">
      <h1>资料服务暂时不可用</h1>
      <p>请稍后重试，或联系团务管理员。</p>
      <button className="button primary" onClick={reset}>
        重试
      </button>
      <a href="/login">返回登录</a>
    </main>
  );
}
