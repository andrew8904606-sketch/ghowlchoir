import { AccessError } from "./policy.mjs";
import type { Actor } from "./session";
import { store } from "./store.mjs";

const prefix = "wechat-codes";
const deletedPrefix = "wechat-code-deletions";
export const wechatCodeId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export type WechatCode = {
  id: string;
  title: string;
  invite: string;
  mode: "redirect" | "display";
  active: boolean;
  expires: string | null;
  updatedAt: string;
};

export function requireWechatCodeAdmin(actor: Actor) {
  if (actor.mode !== "live" || !actor.admin) throw new AccessError("ACCESS_DENIED");
}

export async function listWechatCodes(): Promise<WechatCode[]> {
  const records = store();
  const [keys, deletions] = await Promise.all([records.list(prefix), records.list(deletedPrefix)]);
  const deleted = new Set(deletions.map((key: string) => key.slice(deletedPrefix.length + 1)));
  const codes = await Promise.all(
    keys.filter((key: string) => !deleted.has(key.slice(prefix.length + 1)))
      .map((key: string) => records.get(key) as Promise<WechatCode | null>),
  );
  return codes.filter((code): code is WechatCode => !!code)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getWechatCode(id: string): Promise<WechatCode | null> {
  if (!wechatCodeId.test(id)) return null;
  const records = store();
  const [code, deletion] = await Promise.all([
    records.get(`${prefix}/${id}`),
    records.get(`${deletedPrefix}/${id}`),
  ]);
  return deletion ? null : code;
}

export async function saveWechatCode(input: Record<string, unknown>, create: boolean): Promise<WechatCode> {
  const { id, active } = input;
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const invite = typeof input.invite === "string" && input.invite.length <= 2048
    ? URL.parse(input.invite.trim())
    : null;
  const expiration = typeof input.expires === "string" ? Date.parse(input.expires) : NaN;
  if (typeof id !== "string" || !wechatCodeId.test(id) || !title || title.length > 80 ||
    typeof active !== "boolean" ||
    (input.expires !== null && !Number.isFinite(expiration))) {
    throw new AccessError("WECHAT_CODE_INVALID", 400);
  }
  if (!invite || invite.origin !== "https://weixin.qq.com" ||
    invite.username || invite.password || !/^\/g\/[^/]+$/.test(invite.pathname)) {
    throw new AccessError("WECHAT_INVITE_INVALID", 400);
  }
  const key = `${prefix}/${id}`;
  const deletionKey = `${deletedPrefix}/${id}`;
  const records = store();
  const [previous, deletion] = await Promise.all([records.get(key), records.get(deletionKey)]);
  if (deletion) throw new AccessError("WECHAT_CODE_DELETED", 410);
  if (create && previous) return previous;
  if (!create && !previous) throw new AccessError("NOT_FOUND", 404);

  const code: WechatCode = {
    id, title, invite: invite.href, mode: "display", active,
    expires: Number.isFinite(expiration) ? new Date(expiration).toISOString() : null,
    updatedAt: new Date().toISOString(),
  };
  await records.put(key, code);
  if (await records.get(deletionKey)) {
    await records.delete(key);
    throw new AccessError("WECHAT_CODE_DELETED", 410);
  }
  return code;
}

export async function deleteWechatCode(id: unknown): Promise<void> {
  if (typeof id !== "string" || !wechatCodeId.test(id)) {
    throw new AccessError("WECHAT_CODE_INVALID", 400);
  }
  const key = `${prefix}/${id}`;
  const records = store();
  if (!await records.get(key)) return;

  // A concurrent save may still finish writing the record. The marker keeps
  // that record out of the public route and prevents the ID from being reused.
  await records.put(`${deletedPrefix}/${id}`, { deleted: true });
  await records.delete(key);
}
