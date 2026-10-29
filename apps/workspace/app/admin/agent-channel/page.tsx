import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { requireOfficer } from "../../../lib/session";
import AgentChannelProbe from "../../../components/AgentChannelProbe";
import WorkspaceShell from "../../../components/WorkspaceShell";

export const dynamic = "force-dynamic";
export default async function AgentChannelPage() {
  if (process.env.CHOIR_AGENT_CHANNEL_PROBE !== "1") notFound();
  let actor;
  try {
    actor = await requireOfficer(await headers());
  } catch {
    redirect("/login");
  }
  if (actor.mode !== "live" || !actor.admin) notFound();
  return (
    <WorkspaceShell
      path="admin/agent-channel"
      name={actor.name}
      admin={actor.admin}
      review={false}
      publicUrl={process.env.PUBLIC_SITE_URL || "https://www.ghowlchoir.top"}
      title="文件解析接入验证"
      description="核对文件接收和文字提取是否正常。"
    >
      <AgentChannelProbe />
    </WorkspaceShell>
  );
}
