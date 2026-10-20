import { readFileSync, existsSync } from "node:fs";
import { parseEnv } from "node:util";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const prepared = spawnSync(process.execPath, [path.join(root, "scripts/prepare-public.mjs")], { cwd: root, stdio: "inherit" });
if (prepared.status !== 0) process.exit(prepared.status || 1);
const commands = [
  [
    "apps/public-site",
    "node_modules/astro/bin/astro.mjs",
    ["dev", "--host", "127.0.0.1", "--port", "4173"],
  ],
  [
    "apps/workspace",
    "node_modules/next/dist/bin/next",
    ["dev", "--hostname", "127.0.0.1", "--port", "4174"],
  ],
];
const envFile = path.join(root, "apps/workspace/.env.local");
const workspaceEnv = existsSync(envFile)
  ? parseEnv(readFileSync(envFile, "utf8"))
  : {};
const children = commands.map(([cwd, cli, args]) =>
  spawn(process.execPath, [path.join(root, cli), ...args], {
    cwd: path.join(root, cwd),
    stdio: "inherit",
    env: {
      ...process.env,
      LOCAL_REVIEW: "true",
      ASTRO_TELEMETRY_DISABLED: "1",
      NEXT_TELEMETRY_DISABLED: "1",
      ...(cwd === "apps/workspace"
        ? { LOCAL_REVIEW: workspaceEnv.LOCAL_REVIEW ?? "true" }
        : {}),
    },
  }),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    for (const child of children) child.kill();
    process.exit();
  });
