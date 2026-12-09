import { randomBytes, randomUUID, createHash } from "node:crypto";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { AccessError, officerAllowed } from "./policy.mjs";
import { store } from "./store.mjs";
const digest = (v) => createHash("sha256").update(v).digest("hex");
export const COOKIE = "choir-session";
export function sessionToken(headers) {
  return /(?:^|;\s*)choir-session=([a-f0-9]{64})(?:;|$)/.exec(
    headers.get("cookie") || "",
  )?.[1];
}
export function createIdentity(s) {
  async function officer(id) {
    const a = await s.get("officers/" + id);
    if (!a || !officerAllowed(a) || (await s.get("revoked-officers/" + id)))
      throw new AccessError("OFFICER_REQUIRED", 403);
    return a;
  }
  return {
    async provision({
      email,
      username,
      password,
      name,
      department,
      validUntil,
      admin = false,
    }) {
      email = email.trim().toLowerCase();
      if (username !== undefined) {
        if (typeof username !== "string" || !/^[a-zA-Z0-9_]{3,32}$/.test(username))
          throw new Error("INVALID_OFFICER_INPUT");
        username = username.toLowerCase();
      }
      if (
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        password.length < 12 ||
        password.length > 256 ||
        !name ||
        !["operations", "media", "training"].includes(department) ||
        !Number.isFinite(Date.parse(validUntil)) ||
        Date.parse(validUntil) <= Date.now()
      )
        throw new Error("INVALID_OFFICER_INPUT");
      const emailKey = "emails/" + digest(email);
      if (await s.get(emailKey)) throw new Error("EMAIL_EXISTS");
      const usernameKey = username ? "usernames/" + digest(username) : null;
      if (usernameKey && await s.get(usernameKey)) throw new Error("USERNAME_EXISTS");
      const id = randomUUID();
      const account = {
        id,
        email,
        ...(username ? { username } : {}),
        name,
        department,
        validUntil,
        admin,
        active: true,
        isOfficer: true,
        mode: "live",
        passwordHash: await hashPassword(password),
      };
      await s.put("officers/" + id, account);
      await s.put(emailKey, { id });
      if (usernameKey) await s.put(usernameKey, { id });
      return { id };
    },
    async login(email, password) {
      if (
        typeof email !== "string" ||
        email.length > 254 ||
        typeof password !== "string" ||
        password.length > 256
      )
        throw new AccessError("LOGIN_FAILED", 401);
      const identifier = email.trim().toLowerCase();
      const hash = digest(identifier);
      const pointer = await s.get((identifier.includes("@") ? "emails/" : "usernames/") + hash);
      if (!pointer) {
        // Keep password work for unknown accounts without storing attacker-controlled identifiers.
        await hashPassword(password);
        throw new AccessError("LOGIN_FAILED", 401);
      }
      // Both login aliases share a durable counter. Recheck after recording to account for concurrent writes.
      const bucket =
        "login-attempts/" + pointer.id + "/" + Math.floor(Date.now() / 300000);
      if ((await s.list(bucket)).length >= 10)
        throw new AccessError("LOGIN_FAILED", 401);
      await s.put(bucket + "/" + randomUUID(), { at: Date.now() });
      if ((await s.list(bucket)).length > 10)
        throw new AccessError("LOGIN_FAILED", 401);
      let a;
      try {
        a = await officer(pointer.id);
      } catch {}
      if (!a) {
        await hashPassword(password);
        throw new AccessError("LOGIN_FAILED", 401);
      }
      const ok = await verifyPassword({ hash: a.passwordHash, password });
      if (!ok)
        throw new AccessError("LOGIN_FAILED", 401);
      const token = randomBytes(32).toString("hex"),
        key = digest(token);
      await s.put("sessions/" + key, {
        officerId: a.id,
        expires: Date.now() + 30 * 60 * 1000,
      });
      // A simultaneous revocation must override successful credential verification.
      await officer(a.id);
      return token;
    },
    async session(token) {
      if (!token || !/^[a-f0-9]{64}$/.test(token))
        throw new AccessError("LOGIN_REQUIRED", 401);
      const key = digest(token);
      const session = await s.get("sessions/" + key);
      if (
        !session ||
        session.expires <= Date.now() ||
        (await s.get("revoked-sessions/" + key))
      )
        throw new AccessError("LOGIN_REQUIRED", 401);
      const a = await officer(session.officerId);
      const { passwordHash, totpSecret, email, ...actor } = a;
      return actor;
    },
    async logout(token) {
      if (token && /^[a-f0-9]{64}$/.test(token))
        await s.put("revoked-sessions/" + digest(token), { at: Date.now() });
    },
    async revoke(email) {
      const pointer = await s.get(
        "emails/" + digest(email.trim().toLowerCase()),
      );
      if (!pointer) throw new Error("ACCOUNT_NOT_FOUND");
      await s.put("revoked-officers/" + pointer.id, { at: Date.now() });
    },
  };
}
export function identity() {
  return createIdentity(store());
}
