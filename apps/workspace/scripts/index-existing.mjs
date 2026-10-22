import { readFile, writeFile, mkdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { identity } from "../lib/identity.mjs";
import { createDav } from "../lib/webdav.mjs";
import { repository } from "../lib/repository.mjs";
import { safeStorageKey } from "../lib/policy.mjs";
try { process.loadEnvFile(".env.local"); } catch {}
const mode = process.argv[2] || "scan";
const reportFile = ".local/dav-inventory/inventory.json";
const hash = s => createHash("sha256").update(s).digest("hex");
const identityService = identity();
let token;
try {
  if (!["scan", "import", "sync"].includes(mode) || process.env.CHOIR_STORAGE !== "makers") throw Error("INVALID_MODE");
  // Credentials are read only from the private environment; every DAV call has a current actor.
  token = await identityService.login(process.env.OFFICER_USERNAME || "zddt", process.env.OFFICER_INITIAL_PASSWORD);
  const actor = async () => {
    const a = await identityService.session(token);
    if (!a.admin || a.mode !== "live") throw Error("ADMIN_REQUIRED");
    return a;
  };
  const root = "/dav/" + process.env.JIANGUOYUN_ROOT.replace(/\/$/, "");
  const scope = hash([process.env.MAKERS_PROJECT_ID, process.env.MAKERS_STORE_NAME, root].join("\n"));
  if (mode === "scan") {
    const checkpoint = ".local/dav-inventory/scan-progress.json";
    await mkdir(path.dirname(reportFile), { recursive: true });
    let progress;
    try { progress = JSON.parse(await readFile(checkpoint, "utf8")); } catch (e) { if (e.code !== "ENOENT") throw e; }
    const resume = progress?.scope === scope && progress.queue?.length > 0 && Date.now() - Date.parse(progress.at) < 24 * 3600000;
    const queue = resume ? progress.queue : [""], seen = new Set(resume ? progress.seen : []), files = resume ? progress.files : [], dav = createDav(process.env);
    const parser = fileURLToPath(new URL("parse-dav.py", import.meta.url));
    while (queue.length) {
      const relative = queue.shift();
      if (seen.has(relative)) continue;
      if (seen.size >= 500 || relative.split("/").length > 16) throw Error("SCAN_LIMIT_REACHED");
      if (seen.size) await new Promise(r => setTimeout(r, 200));
      const xml = await dav.listMetadata(await actor(), relative);
      const parsed = spawnSync(process.env.PYTHON || "python", [parser], { input: xml, encoding: "utf8", windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
      if (parsed.status !== 0) throw Error("XML_PARSE_FAILED");
      const entries = JSON.parse(parsed.stdout);
      // Jianguoyun may truncate large listings. Never claim a complete scan in that case.
      if (entries.length >= 750) throw Error("DIRECTORY_MAY_BE_TRUNCATED");
      seen.add(relative);
      const parent = root + (relative ? "/" + relative : "");
      for (const item of entries) {
        const url = new URL(item.href, "https://dav.jianguoyun.com");
        if (url.origin !== "https://dav.jianguoyun.com") throw Error("DAV_OUTSIDE_ROOT");
        const decoded = decodeURIComponent(url.pathname).replace(/\/$/, "");
        if (decoded === parent) continue;
        if (!decoded.startsWith(parent + "/")) throw Error("DAV_OUTSIDE_ROOT");
        const leaf = decoded.slice(parent.length + 1);
        if (!leaf || leaf.includes("/")) throw Error("UNEXPECTED_DIRECTORY_DEPTH");
        const key = (relative ? relative + "/" : "") + leaf;
        try { safeStorageKey("existing/" + key); } catch { files.push({ key, skipped: "unsupported_path" }); continue; }
        if (item.directory) queue.push(key);
        else files.push({ ...item, href: undefined, key });
      }
      if (files.length > 20000) throw Error("SCAN_LIMIT_REACHED");
      await writeFile(checkpoint, JSON.stringify({ scope, at: new Date().toISOString(), queue, seen: [...seen], files }), { mode: 0o600 });
      if (seen.size % 10 === 0) console.log(JSON.stringify({ scannedDirectories: seen.size, files: files.length, remainingDirectories: queue.length }));
    }
    await mkdir(path.dirname(reportFile), { recursive: true });
    await writeFile(reportFile, JSON.stringify({ scope, complete: true, at: new Date().toISOString(), directories: seen.size, files }, null, 2), { mode: 0o600 });
    const extensions = {};
    for (const f of files) { const ext = path.extname(f.key).toLowerCase() || "(none)"; extensions[ext] = (extensions[ext] || 0) + 1; }
    console.log(JSON.stringify({ complete: true, directories: seen.size, files: files.length, extensions, reportFile }));
  } else {
    const report = JSON.parse(await readFile(reportFile, "utf8"));
    if (!report.complete || report.scope !== scope || Date.now() - Date.parse(report.at) > 24 * 3600000) throw Error("SCAN_REPORT_STALE_OR_WRONG_SCOPE");
    const a = await actor(), repo = repository();
    const rows = await repo.list();
    if (mode === "sync") {
      if (!report.files.length && !process.argv.includes("--confirm-empty")) throw Error("EMPTY_SCAN_REQUIRES_CONFIRMATION");
      const current = new Map(report.files.map(f => [f.key, f]));
      let missing = 0, refreshed = 0;
      const eligible = rows.filter(r => r.source === "jianguoyun-import" && r.storageKey?.startsWith("existing/"));
      for (let i = 0; i < eligible.length; i += 3) {
        await Promise.all(eligible.slice(i, i + 3).map(async r => {
          await actor();
          const f = current.get(r.storageKey.slice("existing/".length));
          // Unsupported or ambiguous metadata must not mark an existing record missing.
          if (f?.skipped) return;
          await repo.syncImported(r.id, f ? { sourceMissing: false, bytes: f.bytes, sourceEtag: f.etag, sourceModified: f.modified } : { sourceMissing: true }, a.id);
          if (f) refreshed++; else missing++;
        }));
        if ((i + 3) % 75 === 0) console.log(JSON.stringify({ missing, refreshed }));
      }
      console.log(JSON.stringify({ synchronized: true, missing, refreshed }));
      await writeFile(".local/dav-inventory/sync-result.json", JSON.stringify({ at: new Date().toISOString(), scope, missing, refreshed }), { mode: 0o600 });
    }
    const indexedPaths = new Set(rows.map(r => r.storageKey?.replace(/^existing\//, "")));
    let imported = 0, alreadyIndexed = 0, skipped = 0;
    const pending = [];
    for (const f of report.files) {
      const ext = path.extname(f.key).toLowerCase();
      if (f.skipped || !/\.(pdf|docx?|xlsx?|pptx?|txt|md|csv|zip|rar|7z|jpe?g|png|tiff?|ofd|xml|mxl|musicxml|mscz|sib|musx?|mid|midi|mp3|wav|flac)$/.test(ext) || !Number.isSafeInteger(f.bytes) || f.bytes < 1) { skipped++; continue; }
      const storageKey = "existing/" + f.key;
      safeStorageKey(storageKey);
      if (indexedPaths.has(f.key)) { alreadyIndexed++; continue; }
      const digest = hash(scope + "\n" + storageKey);
      const id = digest.slice(0, 8) + "-" + digest.slice(8, 12) + "-" + digest.slice(12, 16) + "-" + digest.slice(16, 20) + "-" + digest.slice(20, 32);
      // repo.list includes withdrawn records; indexedPaths prevents republishing them.
      indexedPaths.add(f.key);
      const category = /曲库|曲谱|乐谱|谱集|scores/i.test(f.key) ? "score" : /交接|岗位|经验|handbook/i.test(f.key) ? "handbook" : "archive";
      pending.push({ id, title: path.basename(f.key, ext), filename: path.basename(f.key), summary: "由坚果云已有文件建立基础索引。", category, department: "private", allowedUsers: [a.id],
        year: "待整理", version: "原件", previewMode: "none", storageKey, bytes: f.bytes,
        mime: "application/octet-stream", source: "jianguoyun-import", sourceEtag: f.etag, sourceModified: f.modified, createdBy: a.id, updated: new Date().toISOString(), transferBlocked: f.bytes > 4 * 1024 * 1024 });
    }
    for (let i = 0; i < pending.length; i += 3) {
      await Promise.all(pending.slice(i, i + 3).map(async record => {
        await actor();
        await repo.reserve(record);
        await repo.publish(record.id, a.id);
        imported++;
        if (imported % 25 === 0) console.log(JSON.stringify({ imported }));
      }));
    }
    await writeFile(".local/dav-inventory/import-result.json", JSON.stringify({ at: new Date().toISOString(), imported, alreadyIndexed, skipped, ownerOnly: true }, null, 2), { mode: 0o600 });
    console.log(JSON.stringify({ imported, alreadyIndexed, skipped, ownerOnly: true }));
  }
} catch (e) {
  console.error(JSON.stringify({ failed: true, code: e.code || (/^[A-Z_]+$/.test(e.message) ? e.message : "INDEX_OPERATION_FAILED") }));
  process.exitCode = 1;
} finally {
  if (token) await identityService.logout(token).catch(() => {});
}
