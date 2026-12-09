import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { after } from "next/server";
import { rateLimit, safeError, sameOrigin } from "../../../../lib/http";
import { AccessError } from "../../../../lib/policy.mjs";
import { requireOfficer } from "../../../../lib/session";
import { store } from "../../../../lib/store.mjs";

const headers = {"Cache-Control": "private, no-store"};
const prefix = "queue-dispatch-probes/";
const ttl = 10 * 60_000;

async function authorize(request: Request) {
  if (process.env.CHOIR_QUEUE_DISPATCH_PROBE !== "1") throw new AccessError("NOT_FOUND", 404);
  const actor = await requireOfficer(request.headers);
  if (actor.mode !== "live" || !actor.admin) throw new AccessError("NOT_FOUND", 404);
  return actor;
}

export async function POST(request: Request) {
  try {
    const actor = await authorize(request);
    sameOrigin(request);
    rateLimit(`queue-probe:${actor.id}`, 2);
    const id = randomUUID(), key = prefix + id, storage = store();
    const record = {owner: actor.id, registeredAt: Date.now(), completedAt: 0};
    await storage.put(key, record);
    try {
      after(async () => {
        try {
          await setTimeout(15_000);
          await storage.put(key, {...record, completedAt: Date.now()});
        } catch {
          console.error(JSON.stringify({event: "queue-dispatch-probe-write-failed", id}));
        }
      });
    } catch (error) {
      await storage.delete(key);
      throw error;
    }
    return Response.json({id, registeredAt: record.registeredAt}, {status: 202, headers});
  } catch (error) {
    return safeError(error);
  }
}

export async function GET(request: Request) {
  try {
    const actor = await authorize(request);
    const id = new URL(request.url).searchParams.get("id") || "";
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)) throw new AccessError("NOT_FOUND", 404);
    const key = prefix + id, storage = store(), record = await storage.get(key);
    if (!record || record.owner !== actor.id) throw new AccessError("NOT_FOUND", 404);
    const expired = Date.now() - record.registeredAt > ttl;
    if (record.completedAt || expired) await storage.delete(key);
    return Response.json({
      state: record.completedAt ? "completed" : expired ? "expired" : "registered",
      registeredAt: record.registeredAt,
      completedAt: record.completedAt || null,
    }, {headers});
  } catch (error) {
    return safeError(error);
  }
}
