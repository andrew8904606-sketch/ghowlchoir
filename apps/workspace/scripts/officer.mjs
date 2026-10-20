import { identity } from "../lib/identity.mjs";
import { mkdir, writeFile } from "node:fs/promises";
try {
  process.loadEnvFile(".env.local");
} catch {}
const [command, email, department, validUntil] = process.argv.slice(2);
try {
  if (command === "create") {
    const result = await identity().provision({
      email,
      password: process.env.OFFICER_INITIAL_PASSWORD || "",
      name: process.env.OFFICER_NAME || "",
      department,
      validUntil,
      admin: process.env.OFFICER_IS_ADMIN === "true",
    });
    await mkdir(".local/enrollment", { recursive: true });
    await writeFile(
      `.local/enrollment/${result.id}.json`,
      JSON.stringify({ email, ...result }, null, 2),
      { flag: "wx", mode: 0o600 },
    );
    console.log(
      "Officer created. TOTP enrollment saved in private .local/enrollment/" +
        result.id +
        ".json. Deliver privately; never commit this file.",
    );
  } else if (command === "revoke" && email) {
    await identity().revoke(email);
    console.log("Officer revoked; existing sessions will be rejected.");
  } else
    throw new Error(
      "Usage: node scripts/officer.mjs create <email> <department> <expiry> | revoke <email>",
    );
} catch (e) {
  console.error(
    "Officer operation failed:",
    e.code ||
      ([
        "EMAIL_EXISTS",
        "INVALID_OFFICER_INPUT",
        "ACCOUNT_NOT_FOUND",
        "STORE_NOT_CONFIGURED",
      ].includes(e.message) &&
        e.message) ||
      "Check configuration and storage connectivity.",
  );
  process.exitCode = 1;
}
