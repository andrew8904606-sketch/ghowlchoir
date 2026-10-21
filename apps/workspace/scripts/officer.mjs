import { identity } from "../lib/identity.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import { randomBytes, randomUUID } from "node:crypto";
try {
  process.loadEnvFile(".env.local");
} catch {}
const [command, email, department, validUntil] = process.argv.slice(2);
try {
  if (command === "create" || command === "bootstrap") {
    if (command === "bootstrap" && process.env.CHOIR_STORAGE !== "makers")
      throw new Error("BOOTSTRAP_REQUIRES_MAKERS");
    const password = command === "bootstrap"
      ? randomBytes(24).toString("base64url")
      : process.env.OFFICER_INITIAL_PASSWORD || "";
    const delivery = {
      status: "pending",
      email,
      username: process.env.OFFICER_USERNAME || undefined,
      password,
      name: process.env.OFFICER_NAME || "",
      department,
      validUntil,
      admin: command === "bootstrap" || process.env.OFFICER_IS_ADMIN === "true",
      loginUrl: command === "bootstrap" ? "https://workspace.ghowlchoir.top" : process.env.BETTER_AUTH_URL || "https://workspace.ghowlchoir.top",
    };
    // Save credentials before a remote write so a network interruption cannot lose them.
    await mkdir(".local/accounts", { recursive: true });
    const file = `.local/accounts/${randomUUID()}.json`;
    await writeFile(file, JSON.stringify(delivery, null, 2), { flag: "wx", mode: 0o600 });
    const result = await identity().provision({
      email,
      username: delivery.username,
      password,
      name: delivery.name,
      department,
      validUntil,
      admin: delivery.admin,
    });
    await writeFile(file, JSON.stringify({ ...delivery, ...result, status: "created" }, null, 2), { mode: 0o600 });
    console.log("Officer created. Private credentials saved to " + file + ". Never commit this file.");
  } else if (command === "revoke" && email) {
    await identity().revoke(email);
    console.log("Officer revoked; existing sessions will be rejected.");
  } else
    throw new Error(
      "Usage: node scripts/officer.mjs create|bootstrap <email> <department> <expiry> | revoke <email>",
    );
} catch (e) {
  console.error(
    "Officer operation failed:",
    e.code ||
      ([
        "EMAIL_EXISTS",
        "USERNAME_EXISTS",
        "INVALID_OFFICER_INPUT",
        "ACCOUNT_NOT_FOUND",
        "STORE_NOT_CONFIGURED",
        "BOOTSTRAP_REQUIRES_MAKERS",
      ].includes(e.message) &&
        e.message) ||
      "Check configuration and storage connectivity.",
  );
  process.exitCode = 1;
}
