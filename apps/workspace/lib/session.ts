import { randomBytes } from "node:crypto";
import { identity, sessionToken } from "./identity.mjs";
import { siteForHost } from "./site-routing.mjs";

import { reviewEnabled, officerAllowed, AccessError } from "./policy.mjs";
export type Actor = {
  id: string;
  name: string;
  active: boolean;
  isOfficer: boolean;
  department: string;
  validUntil: string;
  mode: "review" | "live";
  admin: boolean;
};
type ReviewEntry = { actor: Actor; expires: number };
const g = globalThis as unknown as {
  reviewSessions?: Map<string, ReviewEntry>;
};
const sessions = (g.reviewSessions ??= new Map());
export function createReviewSession(host: string | null) {
  if (!reviewEnabled(process.env, host))
    throw new AccessError("NOT_FOUND", 404);
  for (const [k, v] of sessions) if (v.expires < Date.now()) sessions.delete(k);
  if (sessions.size > 30) throw new AccessError("TOO_MANY_SESSIONS", 429);
  const token = randomBytes(32).toString("hex");
  sessions.set(token, {
    expires: Date.now() + 3600000,
    actor: {
      id: `review-${randomBytes(8).toString("hex")}`,
      name: "审查团干 · 示例身份",
      active: true,
      isOfficer: true,
      department: "operations",
      validUntil: new Date(Date.now() + 3600000).toISOString(),
      mode: "review",
      admin: true,
    },
  });
  return token;
}
export function dropReviewSession(token: string) {
  sessions.delete(token);
}
export async function requireOfficer(headers: Headers): Promise<Actor> {
  if (siteForHost(headers.get("host")) !== "workspace")
    throw new AccessError("NOT_FOUND", 404);
  const token = /(?:^|;\s*)choir-review=([a-f0-9]{64})(?:;|$)/.exec(
    headers.get("cookie") || "",
  )?.[1];
  if (token && reviewEnabled(process.env, headers.get("host"))) {
    const entry = sessions.get(token);
    if (entry && entry.expires > Date.now() && officerAllowed(entry.actor))
      return entry.actor;
  }
  if (!sessionToken(headers) || !process.env.CHOIR_STORAGE) throw new AccessError("LOGIN_REQUIRED", 401);
  return (await identity().session(sessionToken(headers))) as Actor;
}
