"use client";
export default function Logout({ review }: { review: boolean }) {
  return (
    <button
      className="logout"
      onClick={async () => {
        const response = await fetch(
          review ? "/api/review" : "/api/auth/sign-out",
          {
            method: review ? "DELETE" : "POST",
            headers: { "Content-Type": "application/json" },
            body: review ? undefined : "{}",
          },
        );
        if (response.ok) window.location.href = "/login";
        else alert("退出未成功，请重试。");
      }}
    >
      退出登录 ↗
    </button>
  );
}
