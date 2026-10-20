import { existsSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
const file = fileURLToPath(new URL("../.env.local", import.meta.url));
if (existsSync(file)) {
  console.log("Existing .env.local preserved.");
  process.exit(0);
}
writeFileSync(
  file,
  `# Private local configuration. Never commit or paste this file into chat.
CHOIR_STORAGE=local
MAKERS_STORE_NAME=choir-private-v1
MAKERS_PROJECT_ID=
MAKERS_API_TOKEN=
BETTER_AUTH_URL=http://127.0.0.1:4174
BETTER_AUTH_SECRET=${randomBytes(48).toString("hex")}
PUBLIC_SITE_URL=http://127.0.0.1:4173
JIANGUOYUN_USER=
JIANGUOYUN_APP_PASSWORD=
# Existing dedicated folder relative to /dav/; Chinese names and nested folders are supported.
JIANGUOYUN_ROOT=choir-site
# Set false after real officer account creation.
LOCAL_REVIEW=true
`,
  { flag: "wx" },
);
console.log(
  "Private .env.local created. Secret generated without printing it.",
);
