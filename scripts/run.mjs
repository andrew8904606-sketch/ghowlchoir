import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const action = process.argv[2];
if (!["check", "build"].includes(action))
  throw new Error("Expected check or build");
const commands =
  action === "build"
    ? [
        ["apps/public-site", "node_modules/astro/bin/astro.mjs", ["build"]],
        ["apps/workspace", "node_modules/next/dist/bin/next", ["build"]],
      ]
    : [
        ["apps/public-site", "node_modules/astro/bin/astro.mjs", ["check"]],
        ["apps/workspace", "node_modules/typescript/bin/tsc", ["--noEmit"]],
      ];
for (const [cwd, cli, args] of commands) {
  const result = spawnSync(process.execPath, [path.join(root, cli), ...args], {
    cwd: path.join(root, cwd),
    stdio: "inherit",
    env: {
      ...process.env,
      ASTRO_TELEMETRY_DISABLED: "1",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  });
  if (result.status !== 0) process.exit(result.status || 1);
}
