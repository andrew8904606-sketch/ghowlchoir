import { spawnSync } from "node:child_process";
import { readdir, readFile, writeFile, mkdir, copyFile, unlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workspace = path.join(root, "apps/workspace");
const dist = path.join(root, "apps/public-site/dist");
const result = spawnSync(process.execPath, [path.join(root, "node_modules/astro/bin/astro.mjs"), "build"], {
  cwd: path.join(root, "apps/public-site"), stdio: "inherit",
  env: { ...process.env, ASTRO_TELEMETRY_DISABLED: "1" },
});
if (result.status !== 0) process.exit(result.status || 1);
const generated = path.join(workspace, ".generated");
await mkdir(generated, { recursive: true });
const manifest = path.join(generated, "public-site.json");
let previous;
try { previous = JSON.parse(await readFile(manifest, "utf8")); } catch (e) { if (e.code !== "ENOENT") throw e; }
const publicDir = path.join(workspace, "public");
function destination(relative) {
  const dest = path.resolve(publicDir, relative);
  if (!dest.startsWith(publicDir + path.sep)) throw new Error("Invalid public asset path");
  return dest;
}
// Remove only assets recorded by this build script, never unrelated workspace files.
for (const asset of previous?.assets || []) {
  try { await unlink(destination(asset.slice(1))); } catch (e) { if (e.code !== "ENOENT") throw e; }
}
const pages = {}, assets = [];
async function walk(dir, prefix = "") {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = prefix + entry.name, source = path.join(dir, entry.name);
    if (entry.isDirectory()) { await walk(source, rel + "/"); continue; }
    if (rel.endsWith(".html")) {
      const url = rel === "index.html" ? "/" : rel.endsWith("/index.html") ? "/" + rel.slice(0, -"index.html".length) : "/" + rel;
      pages[url] = await readFile(source, "utf8");
    } else {
      // Build output is public by design; reject accidental private/build inputs.
      if (rel.split("/").some(p => p.startsWith(".") && p !== ".well-known") || /\.(env|pem|key)$/i.test(rel))
        throw new Error("Unexpected private asset in public output");
      const dest = destination(rel);
      await mkdir(path.dirname(dest), { recursive: true });
      await copyFile(source, dest);
      assets.push("/" + rel);
    }
  }
}
await walk(dist);
await writeFile(manifest, JSON.stringify({ pages, assets }));
console.log(`Unified site prepared: ${Object.keys(pages).length} public pages; no private files copied.`);
