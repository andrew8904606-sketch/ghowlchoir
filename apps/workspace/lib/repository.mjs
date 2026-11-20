import { createHash, randomUUID } from "node:crypto";
import { store } from "./store.mjs";
import { AccessError } from "./policy.mjs";
import { effectiveKeywords } from "./library-search.mjs";
import { generationActive } from "./document-generation-state.mjs";
import { summaryBinding, summaryRevision, validateSummary } from "./resource-summary.mjs";
import { encryptedRecordBytes } from "./document-budget.mjs";
export function createRepository(s) {
  const missingKey = (id, storageKey) => "missing/" + id + "/" + createHash("sha256").update(storageKey).digest("hex");
  const valid = (id) => {
    if (typeof id !== "string" || !/^[a-zA-Z0-9-]{1,100}$/.test(id))
      throw new AccessError("NOT_FOUND", 404);
    return id.toLowerCase();
  };
  return {
    /** @param {((resource: import("./resources").Resource) => boolean) | null} canReadPublished */
    async get(id, view = "full", canReadPublished = null) {
      id = valid(id);
      const r = await s.get("resources/" + id);
      if (!r) return null;
      const [missing, withdrawn, ready] = await Promise.all([
        r.storageKey ? s.get(missingKey(id, r.storageKey)) : null,
        s.get("withdrawals/" + id),
        s.get("ready/" + id),
      ]);
      if (missing || withdrawn?.deleted) return null;
      if ((view !== "full" || canReadPublished) && (withdrawn || r.sourceMissing || !ready)) return null;
      if (canReadPublished && !canReadPublished({ ...r, status: "published" })) return null;
      delete r.generationInitial;
      if (view === "header") return { ...r, status: "published" };
      const includeKeywords = view !== "summary";
      const [result, summaryEdit, edits] = await Promise.all([
        r.documentVersion ? s.get("document-results/" + r.documentVersion) : null,
        s.get("summary-edits/" + id),
        includeKeywords
          ? s.list("keyword-edits/" + id).then(keys => Promise.all(keys.map(key => s.get(key))))
          : [],
      ]);
      if (r.documentVersion) {
        if (result && (!result.state || result.state === "complete") && typeof result.summary === "string" && Array.isArray(result.automaticKeywords) && result.resourceId === r.id && result.sourceSha256 === r.sha256) {
          r.summary = result.summary; r.automaticKeywords = result.automaticKeywords;
          if(result.summarySource){r.summarySource=result.summarySource;r.summaryReviewRequired=result.summaryReviewRequired===true;}
          if(view==="full"&&result.scoreSearchResult)r.scoreSearchResult=result.scoreSearchResult;
          r.generation = { state:"complete", readingIssues:result.readingIssues,...(result.scoreSearchResult?{scoreOutcome:result.scoreSearchResult.status}:{}) };
        } else if (view === "full") {
          const job = await s.get("document-jobs/" + r.documentVersion);
          r.generation = job?.resourceId === r.id ? {state:generationActive(job.state) && job.deadline<Date.now()?"interrupted":job.state,
            code:job.code,method:job.method,updated:job.updated,sections:job.sections,tables:job.tables,textBytes:job.textBytes,searchPhase:job.searchPhase} : {state:"waiting_file",...(r.category==="score"?{method:"score-search"}:{})};
        }
      }
      if(summaryEdit?.binding===summaryBinding(r)){r.summary=summaryEdit.summary;r.summaryRevision=summaryEdit.revision;}
      r.summaryRevision=summaryRevision(r);
      if (includeKeywords) {
        r.keywordItems = effectiveKeywords(r, edits.filter(Boolean));
        r.keywords = r.keywordItems.map(word => word.value);
      }
      if (withdrawn) return { ...r, status: "withdrawn" };
      if (r.sourceMissing) return { ...r, status: "source-missing", previewCurrent: false };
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
    async list(view = "full") {
      const keys = await s.list("resources");
      const rows = [];
      for (let i = 0; i < keys.length; i += 25) {
        const batch = await Promise.all(
          keys
            .slice(i, i + 25)
            .map((k) => this.get(k.slice("resources/".length), view)),
        );
        rows.push(...batch.filter(Boolean));
      }
      const accesses = await Promise.all((await s.list("access")).map(async key => [key.slice("access/".length), await s.get(key)]));
      const access = new Map(accesses);
      return rows.sort((a, b) => {
        const aAt = access.get(a.id)?.at > a.updated ? access.get(a.id).at : "";
        const bAt = access.get(b.id)?.at > b.updated ? access.get(b.id).at : "";
        return bAt.localeCompare(aAt) || b.updated.localeCompare(a.updated);
      });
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
    async replace(id, expectedKey, metadata) {
      id = valid(id);
      const current = await s.get("resources/" + id);
      if (!current || current.storageKey !== expectedKey || await s.get("withdrawals/" + id))
        throw new AccessError("FILE_CHANGED", 409);
      delete current.generationInitial;
      // Manual keywords live in separate objects and are never rewritten by an upload.
      await s.put("resources/" + id, { ...current, ...metadata, automaticKeywords: [], lastAccessedAt: null });
      if(current.documentVersion && current.documentVersion!==metadata.documentVersion) {
        await s.delete("document-results/"+current.documentVersion).catch(()=>{});
        await s.delete("document-jobs/"+current.documentVersion).catch(()=>{});
      }
    },
    async editKeyword(id, edit) {
      id = valid(id);
      const resource = await this.get(id);
      if (!resource || resource.status !== "published") throw new AccessError("NOT_FOUND", 404);
      const wordId = valid(edit.id || randomUUID());
      const key = "keyword-edits/" + id + "/" + wordId;
      const previous = await s.get(key);
      if ((previous?.revision || null) !== (edit.revision || null))
        throw new AccessError("KEYWORD_CHANGED", 409);
      const value = edit.value;
      if (value !== null && (typeof value !== "string" || !value.trim() || value.length > 200))
        throw new AccessError("INVALID_KEYWORD", 400);
      if (value && resource.keywordItems.some(w => w.id !== wordId && w.value === value.trim()))
        throw new AccessError("KEYWORD_EXISTS", 409);
      const word = { id: wordId, value: value === null ? null : value.trim(), source: "manual", revision: randomUUID() };
      await s.put(key, word);
      return word;
    },
    async editSummary(id, edit) {
      id=valid(id);
      const resource=await this.get(id);
      if(!resource||resource.status!=="published")throw new AccessError("NOT_FOUND",404);
      const summary=validateSummary(edit.summary);
      if(edit.revision!==resource.summaryRevision)throw new AccessError("SUMMARY_CHANGED",409);
      const record={binding:summaryBinding(resource),summary,revision:randomUUID()};
      const result=resource.documentVersion?await s.get("document-results/"+resource.documentVersion):null;
      if(encryptedRecordBytes(record)+(result?encryptedRecordBytes(result):0)+(resource.scoreSearch?encryptedRecordBytes(resource.scoreSearch):0)+512>100*1024)throw new AccessError("SUMMARY_TOO_LARGE",400);
      await s.put("summary-edits/"+id,record);
    },
    async forgetMissing(id, expectedKey) {
      // Only called after a confirmed upstream 404 for this exact original.
      id = valid(id);
      const current = await s.get("resources/" + id);
      if (!current || current.storageKey !== expectedKey) throw new AccessError("FILE_CHANGED", 409);
      // Bind removal to the missing original, so a late 404 can never remove a replacement.
      // The encrypted tombstone is the logical deletion; no read-then-delete race on the index.
      await s.put(missingKey(id, expectedKey), { at: new Date().toISOString() });
    },
    async removeConfirmed(id, expectedKey, actorId) {
      id = valid(id);
      const current = await s.get("resources/" + id);
      if (!current || current.storageKey !== expectedKey) throw new AccessError("FILE_CHANGED", 409);
      await this.audit(actorId, id, "delete", "allowed");
      // Permanent per-resource deletion wins over late upload completion.
      await s.put("withdrawals/" + id, { deleted: true, storageKey: expectedKey, actorId, at: new Date().toISOString() });
      await s.delete("summary-edits/"+id).catch(()=>{});
      if(current.documentVersion) {
        await s.delete("document-results/"+current.documentVersion).catch(()=>{});
        await s.delete("document-jobs/"+current.documentVersion).catch(()=>{});
      }
    },
    async recordAccess(id, at = new Date().toISOString()) {
      await s.put("access/" + valid(id), { at });
    },
    async operation(id, state) {
      await s.put("operations/" + valid(id), { ...state, updated: new Date().toISOString() });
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
