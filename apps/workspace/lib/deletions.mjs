import { AccessError, officerAllowed, resourceAllowed } from "./policy.mjs";

export function createDeletions({ repo, cos, reauthorize }) {
  function allowed(actor) {
    if (actor?.mode !== "live" || !officerAllowed(actor)) throw new AccessError("OFFICER_REQUIRED", 403);
  }
  return {
    async remove(actor, id, revision) {
      allowed(actor);
      const resource = await repo.get(id);
      if (!resource || !resourceAllowed(actor, resource, "metadata")) throw new AccessError("NOT_FOUND", 404);
      if (!revision || revision !== resource.updated) throw new AccessError("FILE_CHANGED", 409);
      if (resource.storageProvider !== "cos") throw new AccessError("DELETE_PROVIDER_UNSUPPORTED", 409);
      cos.assertLocation(resource);
      if (resource.uploadGrantExpiresAt > Date.now()) throw new AccessError("DELETE_UPLOAD_ACTIVE", 409);
      await cos.check(actor);
      const fresh = await reauthorize(); allowed(fresh);
      if (fresh.id !== actor.id) throw new AccessError("ACCESS_DENIED", 403);
      const latest = await repo.get(id);
      if (!latest || !resourceAllowed(fresh, latest, "metadata") || latest.storageKey !== resource.storageKey || latest.updated !== revision)
        throw new AccessError("FILE_CHANGED", 409);
      async function removeAndVerify(target) {
        let failure;
        try { await cos.remove(fresh, target); } catch (error) { failure = error; }
        let absent = false;
        try { await cos.head(fresh, target); }
        catch (error) {
          if (error.code === "SOURCE_NOT_FOUND") absent = true;
          else if (failure) throw failure;
          else throw new AccessError("DELETE_UNCONFIRMED", 503);
        }
        if (!absent) throw failure || new AccessError("DELETE_UNCONFIRMED", 503);
      }
      // Clean a leftover incoming copy before removing the usable original.
      if (resource.uploadGrantExpiresAt === 0) {
        const incoming = { ...resource, storageKey: resource.storageKey.replace(/^archives\//, "archives/incoming/") };
        let exists = true;
        try { await cos.head(fresh, incoming); }
        catch (error) { if (error.code === "SOURCE_NOT_FOUND") exists = false; else throw error; }
        if (exists) await removeAndVerify(incoming);
      }
      await removeAndVerify(resource);
      await cos.confirmBucket(fresh);
      try { await repo.removeConfirmed(id, resource.storageKey, fresh.id); }
      catch (error) {
        if (error.code === "FILE_CHANGED") throw error;
        // A lost write acknowledgement must not turn a completed deletion into failure.
        try { if (await repo.get(id) === null) return { ok: true }; } catch {}
        throw new AccessError("DELETE_INDEX_CLEANUP_FAILED", 503);
      }
      return { ok: true };
    },
  };
}
