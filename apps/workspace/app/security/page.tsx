import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireOfficer } from "../../lib/session";
import WorkspaceShell from "../../components/WorkspaceShell";
export const dynamic = "force-dynamic";
export default async function Security() {
  let actor;
  try {
    actor = await requireOfficer(await headers());
  } catch {
    redirect("/login");
  }
  return (
    <WorkspaceShell
      path="security"
      name={actor.name}
      admin={actor.admin}
      review={actor.mode === "review"}
      publicUrl={process.env.PUBLIC_SITE_URL || "https://www.ghowlchoir.top"}
      title="账号与登录安全"
    >
      <section className="document-detail security-info">
        <p>
          使用个人账号或关联邮箱和密码登录。会话30分钟后过期，需要重新登录。
        </p>
        <p>请妥善保管个人密码。忘记密码或需要停用账号时，请联系团务管理员。</p>
        <a className="button secondary" href="/">
          返回工作台
        </a>
      </section>
    </WorkspaceShell>
  );
}
