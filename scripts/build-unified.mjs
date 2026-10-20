import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const [script, args, cwd] of [
  ["scripts/prepare.mjs", [], root],
  ["scripts/prepare-public.mjs", [], root],
  ["node_modules/next/dist/bin/next", ["build", "--webpack"], path.join(root, "apps/workspace")],
  ["scripts/verify-edge-build.mjs", [], root],
  ["scripts/expose-dependencies.mjs", [], root],
]) {
  const result = spawnSync(process.execPath, [path.join(root, script), ...args], {
    cwd, stdio: "inherit", env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
  });
  if (result.status !== 0) process.exit(result.status || 1);
}
