import { readFile, access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../apps/workspace");
const output = path.join(app, ".next");
const manifest = JSON.parse(await readFile(path.join(output, "server/middleware-manifest.json"), "utf8"));
const entry = manifest.middleware?.["/"];
if (!entry || !entry.files?.includes("server/edge-runtime-webpack.js"))
  throw new Error("Makers requires the Webpack Edge middleware build; do not switch to Turbopack or Node proxy.");
for (const file of entry.files) {
  const resolved = path.resolve(output, file);
  if (!resolved.startsWith(output + path.sep)) throw new Error("Invalid middleware build path");
  await access(resolved);
}
console.log("Makers Edge middleware verified: Webpack runtime and entry files present.");
