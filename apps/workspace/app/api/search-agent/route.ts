import { randomUUID } from "node:crypto";
import { sameOrigin, rateLimit, safeError, smallJson } from "../../../lib/http";
import { AccessError } from "../../../lib/policy.mjs";
import { getResource, resourcesFor } from "../../../lib/resources";
import { requireOfficer } from "../../../lib/session";
import { store } from "../../../lib/store.mjs";
import { searchAgentProvider } from "../../../lib/search-agent/provider.mjs";
import { searchAgent } from "../../../lib/search-agent/graph.mjs";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  try {
    const actor = await requireOfficer(request.headers);
    sameOrigin(request);
    rateLimit("search-agent:" + actor.id, 8);
    const input = await smallJson(request);
    const query = typeof input.query === "string" ? input.query.trim() : "";
    if (!query || query.length > 1500 || (input.resumeId != null &&
        (typeof input.resumeId !== "string" || !/^[0-9a-f-]{36}$/.test(input.resumeId))))
      throw new AccessError("INVALID_INPUT", 400);
    const provider = searchAgentProvider();
    if (!provider)
      return Response.json({ message: "智能搜索尚未配置。你仍可使用普通搜索。" }, { status: 503, headers });
    let previous = null;
    if (input.resumeId) {
      const record = await store().get("search-agent/clarifications/" + input.resumeId);
      if (!record || record.actor !== actor.id || record.expires <= Date.now())
        return Response.json({ message: "这次搜索的补充入口已失效，请重新搜索。" }, { status: 410, headers });
      previous = record.state;
    }
    const abort = new AbortController();
    const signal = AbortSignal.any([request.signal, abort.signal, AbortSignal.timeout(55000)]);
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: object) => {
          if (!abort.signal.aborted && !request.signal.aborted)
            controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        };
        try {
          send({ type: "progress", phase: "读取资料索引" });
          const resources = await resourcesFor(actor);
          const result = await searchAgent({
            resources, query, previous, provider, signal,
            allowBridge: process.env.SEARCH_AGENT_BRIDGE === "1",
            allowWeb: input.allowWeb === true && actor.mode === "live",
            verifyResource: (id: string) => getResource(actor, id, "card"),
            onProgress: (event: { phase: string }) => send({ type: "progress", ...event }),
          });
          if (!result) throw new Error("Missing search result");
          if (result.status === "needs_input" && !signal.aborted) {
            const resumeId = randomUUID();
            await store().put("search-agent/clarifications/" + resumeId, {
              actor: actor.id, expires: Date.now() + 30 * 60_000, state: result.checkpoint,
            });
            send({ type: "result", status: result.status, question: result.question, resumeId, items: [], missing: [] });
          } else if (result.status === "needs_input") {
            send({ type: "result", status: "failed", code: "SEARCH_AGENT_TIMEOUT", items: [], missing: [] });
          } else {
            send({ type: "result", ...result });
          }
        } catch {
          send({ type: "result", status: "failed", code: "SEARCH_AGENT_UNAVAILABLE", items: [], missing: [] });
        } finally {
          if (!abort.signal.aborted) controller.close();
        }
      },
      cancel() { abort.abort(); },
    });
    return new Response(stream, { headers: { ...headers, "Content-Type": "application/x-ndjson; charset=utf-8" } });
  } catch (error) { return safeError(error); }
}
