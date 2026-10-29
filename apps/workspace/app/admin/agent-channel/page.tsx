import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { requireOfficer } from "../../../lib/session";
import AgentChannelProbe from "../../../components/AgentChannelProbe";

export const dynamic = "force-dynamic";
export default async function AgentChannelPage() {
  if(process.env.CHOIR_AGENT_CHANNEL_PROBE !== "1") notFound();
  let actor;
  try{actor=await requireOfficer(await headers());}catch{redirect("/login");}
  if(actor.mode !== "live" || !actor.admin) notFound();
  return <main className="workspace-main"><AgentChannelProbe /></main>;
}
