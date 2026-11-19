import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import WechatCodes from "../../../components/WechatCodes";
import WorkspaceShell from "../../../components/WorkspaceShell";
import { requireOfficer } from "../../../lib/session";
import { listWechatCodes } from "../../../lib/wechat-codes";

export default async function WechatCodesPage() {
  let actor;
  try {
    actor = await requireOfficer(await headers());
  } catch {
    redirect("/login");
  }
  if (actor.mode !== "live" || !actor.admin) notFound();
  return (
    <WorkspaceShell
      path="admin/wechat-codes"
      name={actor.name}
      admin={true}
      review={false}
      publicUrl={process.env.PUBLIC_SITE_URL || "https://www.ghowlchoir.top"}
      title="微信群活码"
      description="创建可重复使用的入群二维码。群邀请更新后，已发布的活码可以继续使用。"
    >
      <WechatCodes initialCodes={await listWechatCodes()} initialTime={Date.now()} publicOrigin="https://www.ghowlchoir.top" />
    </WorkspaceShell>
  );
}
