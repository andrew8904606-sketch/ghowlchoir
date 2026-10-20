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
      <h1>账号已启用双重验证</h1>
      <p>
        每次登录都需要密码和验证器中的六位代码。会话30分钟后过期，需要重新登录。
      </p>
      <p>遗失验证器时，请联系团务管理员撤销旧账号并重新开通。</p>
      <a href="/">返回工作区</a>
    </main>
  );
}
