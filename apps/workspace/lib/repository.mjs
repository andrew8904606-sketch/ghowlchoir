import { randomUUID } from "node:crypto";
import { store } from "./store.mjs";
import { AccessError } from "./policy.mjs";
export function createRepository(s) {
  const valid = (id) => {
    if (!/^[a-zA-Z0-9-]{1,100}$/.test(id))
      throw new AccessError("NOT_FOUND", 404);
    return id.toLowerCase();
  };
  return {
    async get(id) {
      id = valid(id);
      const r = await s.get("resources/" + id);
      if (!r) return null;
      const withdrawn = await s.get("withdrawals/" + id);
      if (withdrawn) return { ...r, status: "withdrawn" };
      if (r.sourceMissing) return { ...r, status: "source-missing", previewCurrent: false };
      const ready = await s.get("ready/" + id);
      if (ready)
        return {
          ...r,
          status: "published",
          uploadState: "ready",
          previewCurrent: r.previewMode === "pdf",
        };
      return {
        ...r,
        status: "draft",
        previewCurrent: false,
        uploadState: (await s.get("failures/" + id)) ? "failed" : "pending",
      };
    },
    async list() {
      const keys = await s.list("resources");
      const rows = [];
      for (let i = 0; i < keys.length; i += 25) {
        const batch = await Promise.all(
          keys
            .slice(i, i + 25)
            .map((k) => this.get(k.slice("resources/".length))),
        );
        rows.push(...batch.filter(Boolean));
      }
      return rows.sort((a, b) => b.updated.localeCompare(a.updated));
    },
    async reserve(r) {
      valid(r.id);
      if (await s.get("resources/" + r.id))
        throw new AccessError("FILE_CONFLICT", 409);
      await s.put("resources/" + r.id, {
        ...r,
        status: "draft",
        previewCurrent: false,
        uploadState: "pending",
      });
    },
    async syncImported(id, metadata, actorId) {
      id = valid(id);
      const r = await s.get("resources/" + id);
      if (!r || r.source !== "jianguoyun-import")
        throw new AccessError("ACCESS_DENIED", 403);
      // Preserve permissions, categorisation and permanent manual withdrawals.
      const { sourceMissing, bytes, sourceEtag, sourceModified } = metadata;
      await this.audit(actorId, id, "source-sync", "allowed");
      await s.put("resources/" + id, { ...r, sourceMissing: !!sourceMissing,
        ...(bytes !== undefined ? { bytes, transferBlocked: bytes > 4 * 1024 * 1024, sourceEtag, sourceModified } : {}),
        sourceCheckedAt: new Date().toISOString() });
    },
    async publish(id, actorId) {
      id = valid(id);
      if (!(await s.get("resources/" + id)))
        throw new AccessError("NOT_FOUND", 404);
      await this.audit(actorId, id, "upload", "allowed");
      await s.put("ready/" + id, { at: new Date().toISOString() });
    },
    async fail(id) {
      await s.put("failures/" + valid(id), { at: new Date().toISOString() });
    },
    async withdraw(id, actorId) {
      id = valid(id);
      await s.put("withdrawals/" + id, {
        at: new Date().toISOString(),
        actorId,
      });
      await this.audit(actorId, id, "withdraw", "allowed");
    },
    async audit(actorId, resourceId, action, outcome) {
      await s.put(
        "audit/" + new Date().toISOString().slice(0, 10) + "/" + randomUUID(),
        { actorId, resourceId, action, outcome, at: new Date().toISOString() },
      );
    },
  };
}
export function repository() {
  return createRepository(store());
}
