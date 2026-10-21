import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireOfficer } from "../../lib/session";
export const dynamic = "force-dynamic";
export default async function Security() {
  try {
    await requireOfficer(await headers());
  } catch {
    redirect("/login");
  }
  return (
    <main className="standalone-error">
      <h1>账号与登录安全</h1>
      <p>
        使用个人账号或关联邮箱和密码登录。会话30分钟后过期，需要重新登录。
      </p>
      <p>请妥善保管个人密码。忘记密码或需要停用账号时，请联系团务管理员。</p>
      <a href="/">返回工作区</a>
    </main>
  );
}
