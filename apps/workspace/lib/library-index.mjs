import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";

const prefixes = [
  "resources", "ready", "withdrawals", "missing",
  "summary-edits", "keyword-edits", "document-results", "access",
];
const shardCount = 8;

export function libraryCard(resource) {
  const {
    id, filename, category, bytes, updated, year, version, status, title,
    archiveOrigin, summary, summaryReviewRequired, documentVersion,
  } = resource;
  return {
    id, filename, category, bytes, updated, year, version, status, title,
    archiveOrigin, summary, summaryReviewRequired, documentVersion,
  };
}

async function versions(store) {
  const groups = await Promise.all(prefixes.map(prefix => store.entries(prefix, true)));
  const entries = groups.flat().sort((a, b) => a.key.localeCompare(b.key));
  if (entries.some(entry => !entry.etag)) return null;
  const byId = new Map(), results = new Map();
  for (const entry of entries) {
    const [prefix, id] = entry.key.split("/");
    if (prefix === "document-results") results.set(id, entry.etag);
    else {
      if (!byId.has(id)) byId.set(id, {});
      const fields = byId.get(id);
      if (prefix === "resources") fields.exists = true;
      if (prefix === "ready") fields.ready = true;
      if (prefix === "withdrawals") fields.withdrawn = true;
      (fields.versions ??= []).push([entry.key, entry.etag]);
    }
  }
  return { byId, results, revision: JSON.stringify(entries) };
}

function rowRevision(fields, results, version) {
  return createHash("sha256")
    .update(JSON.stringify([fields.versions, results.get(version) ?? null]))
    .digest("hex");
}

function toRow(resource, access) {
  return {
    ...libraryCard(resource),
    department: resource.department,
    allowedUsers: resource.allowedUsers,
    keywords: resource.keywords,
    accessAt: access?.at > resource.updated ? access.at : "",
  };
}

function order(rows) {
  return rows.sort((a, b) => (b.accessAt || "").localeCompare(a.accessAt || "") ||
    b.updated.localeCompare(a.updated) || a.id.localeCompare(b.id));
}

export async function readLibraryIndex(store, repository) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const current = await versions(store);
    if (!current) break;
    const shards = Array.from({ length: shardCount }, () => []);
    for (const [id, fields] of current.byId) {
      if (!fields.exists || !fields.ready || fields.withdrawn) continue;
      const bucket = createHash("sha256").update(id).digest()[0] % shardCount;
      shards[bucket].push([id, fields]);
    }
    const encodedShards = await Promise.all(shards.map((entries, index) =>
      entries.length ? store.get("library-index-v1/" + index).catch(() => null) : null,
    ));
    const rows = [];
    const writes = [];
    // Batch refreshes across the index so an empty cache does not fan out unbounded reads.
    for (let start = 0; start < shardCount; start += 2) {
      await Promise.all(shards.slice(start, start + 2).map(async (entries, offset) => {
        if (!entries.length) return;
        const key = "library-index-v1/" + (start + offset);
        const encoded = encodedShards[start + offset];
        let previous = {};
        if (typeof encoded === "string") {
          try {
            previous = JSON.parse(gunzipSync(Buffer.from(encoded, "base64")).toString("utf8"));
          } catch {
            // The source records can rebuild an unreadable cache.
          }
        }
        const updated = Object.create(null);
        let changed = Object.keys(previous).length !== entries.length;
        for (let i = 0; i < entries.length; i += 12) {
          await Promise.all(entries.slice(i, i + 12).map(async ([id, fields]) => {
            const cached = Object.hasOwn(previous, id) ? previous[id] : null;
            if (cached && cached.revision === rowRevision(fields, current.results, cached.row?.documentVersion)) {
              updated[id] = cached;
              return;
            }
            changed = true;
            const resource = await repository.get(id, "card");
            const row = resource ? toRow(resource, await store.get("access/" + id)) : null;
            updated[id] = { revision: rowRevision(fields, current.results, row?.documentVersion), row };
          }));
        }
        for (const entry of Object.values(updated)) if (entry.row) rows.push(entry.row);
        if (changed) writes.push([key, updated]);
      }));
    }
    if (!writes.length) return order(rows);
    // A fill racing a write must never associate newly read data with an old version.
    if ((await versions(store))?.revision !== current.revision) continue;
    await Promise.all(writes.map(async ([key, contents]) => {
      try {
        await store.put(key, gzipSync(JSON.stringify(contents)).toString("base64"));
      } catch {
        // A cache write failure cannot make the authoritative library unavailable.
      }
    }));
    return order(rows);
  }
  return (await repository.list("card")).map(resource => toRow(resource));
}
