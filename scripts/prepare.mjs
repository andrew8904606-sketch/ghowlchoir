import { cp, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const destination = path.join(root, "apps/workspace/public");
await mkdir(destination, { recursive: true });
for (const [src, dest] of [
  ["build/pdf.worker.min.mjs", "pdf.worker.min.mjs"],
  ["standard_fonts", "pdf-fonts"],
  ["cmaps", "pdf-cmaps"],
])
  await cp(
    path.join(root, "node_modules/pdfjs-dist", src),
    path.join(destination, dest),
    { recursive: true },
  );
console.log("Local PDF viewer assets prepared. No private files are copied.");
