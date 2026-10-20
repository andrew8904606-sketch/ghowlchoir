import { readdir, mkdir, lstat, symlink, realpath } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Makers' Next.js adapter scans <app>/node_modules even when npm hoists packages.
// Expose installed packages there without another install or a directory cycle.
export async function exposeDependencies(repository, app) {
  const source = path.join(repository, "node_modules");
  const destination = path.join(app, "node_modules");
  await mkdir(destination, { recursive: true });
  let count = 0;
  async function expose(name) {
    const from = path.join(source, name), to = path.join(destination, name);
    const resolved = await realpath(from);
    // npm workspace links point back into apps/. Never link them recursively.
    if (!resolved.startsWith(source + path.sep)) return;
    try {
      await lstat(to);
      return; // Preserve npm's existing nested packages.
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    await mkdir(path.dirname(to), { recursive: true });
    await symlink(process.platform === "win32" ? resolved : path.relative(path.dirname(to), resolved), to,
      process.platform === "win32" ? "junction" : "dir");
    count++;
  }
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    if (entry.name.startsWith("@") && entry.isDirectory()) {
      for (const child of await readdir(path.join(source, entry.name), { withFileTypes: true }))
        if (child.isDirectory() || child.isSymbolicLink()) await expose(entry.name + "/" + child.name);
    } else if (entry.isDirectory() || entry.isSymbolicLink()) await expose(entry.name);
  }
  // Fail here, rather than letting the platform silently treat this as a pure site.
  await realpath(path.join(destination, "next", "package.json"));
  console.log(`Makers adapter dependencies ready (${count} package links added).`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  await exposeDependencies(root, path.join(root, "apps/workspace"));
}
