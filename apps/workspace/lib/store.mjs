import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { mkdir, readFile, writeFile, rename, readdir, unlink, stat } from "node:fs/promises";
import path from "node:path";
import { getStore } from "@edgeone/pages-blob";
export function createStore(env = process.env) {
  const secret = env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("STORE_NOT_CONFIGURED");
  const key = createHash("sha256").update(secret).digest();
  const local = env.CHOIR_STORAGE === "local";
  if (local && env.NODE_ENV === "production")
    throw new Error("LOCAL_STORAGE_FORBIDDEN");
  if (!local && env.CHOIR_STORAGE !== "makers")
    throw new Error("STORE_NOT_CONFIGURED");
  // Development data is runtime-only and must never enter deployment traces.
  const dir = path.resolve(
    /* turbopackIgnore: true */ env.CHOIR_LOCAL_DATA || path.join(/* turbopackIgnore: true */ process.cwd(), ".local", "makers-data"),
  );
  const explicit=env.MAKERS_PROJECT_ID&&env.MAKERS_API_TOKEN;
  const projectId=explicit?env.MAKERS_PROJECT_ID:env.PAGES_PROJECT_ID;
  const token=explicit?env.MAKERS_API_TOKEN:env.PAGES_BLOB_DEPLOY_CREDENTIAL;
  const remote = local
    ? null
    : projectId && token
      ? getStore({
          name: env.MAKERS_STORE_NAME || "choir-private-v1",
          projectId,
          token,
          consistency: "strong",
        })
      : getStore(env.MAKERS_STORE_NAME || "choir-private-v1");
  function safe(k) {
    if (
      !/^[a-z0-9][a-z0-9/_-]*$/.test(k) ||
      k.includes("//") ||
      k.endsWith("/")
    )
      throw new Error("INVALID_INDEX_KEY");
    return k;
  }
  function seal(value) {
    const iv = randomBytes(12),
      c = createCipheriv("aes-256-gcm", key, iv);
    const data = Buffer.concat([
      c.update(JSON.stringify(value), "utf8"),
      c.final(),
    ]);
    return JSON.stringify({
      v: 1,
      iv: iv.toString("base64"),
      tag: c.getAuthTag().toString("base64"),
      data: data.toString("base64"),
    });
  }
  function open(text) {
    const e = JSON.parse(text);
    if (e.v !== 1) throw new Error("INVALID_ENVELOPE");
    const c = createDecipheriv("aes-256-gcm", key, Buffer.from(e.iv, "base64"));
    c.setAuthTag(Buffer.from(e.tag, "base64"));
    return JSON.parse(
      Buffer.concat([
        c.update(Buffer.from(e.data, "base64")),
        c.final(),
      ]).toString(),
    );
  }
  return {
    async delete(k) {
      safe(k);
      if (local) {
        try { await unlink(path.join(dir, k + ".json")); }
        catch (e) { if (e.code !== "ENOENT") throw e; }
      } else await remote.delete(k);
    },
    async get(k) {
      safe(k);
      let text;
      if (local) {
        try {
          text = await readFile(path.join(dir, k + ".json"), "utf8");
        } catch (e) {
          if (e.code === "ENOENT") return null;
          throw e;
        }
      } else {
        text = await remote.get(k, { consistency: "strong" });
      }
      return text === null ? null : open(text);
    },
    async put(k, value) {
      safe(k);
      const text = seal(value);
      if (Buffer.byteLength(text) > 512000)
        throw new Error("INDEX_RECORD_TOO_LARGE");
      if (local) {
        const file = path.join(dir, k + ".json");
        await mkdir(path.dirname(file), { recursive: true });
        const temp = file + "." + randomUUID() + ".tmp";
        await writeFile(temp, text, { flag: "wx", mode: 0o600 });
        await rename(temp, file);
      } else {
        await remote.set(k, text, { cacheControl: "private, no-store" });
      }
    },
    async list(prefix) {
      return (await this.entries(prefix, false)).map(blob => blob.key);
    },
    async entries(prefix, versioned = false) {
      safe(prefix);
      if (local) {
        const base = path.join(/* turbopackIgnore: true */ dir, prefix);
        const result = [];
        async function walk(d) {
          let entries;
          try {
            entries = await readdir(d, { withFileTypes: true });
          } catch (e) {
            if (e.code === "ENOENT") return;
            throw e;
          }
          for (const e of entries) {
            const f = path.join(d, e.name);
            if (e.isDirectory()) await walk(f);
            else if (e.name.endsWith(".json")) {
              const key = path.relative(dir, f).replaceAll("\\", "/").slice(0, -5);
              if (!versioned) result.push({ key });
              else {
                const info = await stat(f, { bigint: true, throwIfNoEntry: false });
                if (info) result.push({ key, etag: `${info.ino}:${info.mtimeNs}:${info.size}` });
              }
            }
          }
        }
        await walk(base);
        return result.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
      }
      const result = await remote.list({
        prefix: prefix + "/",
        consistency: "strong",
      });
      return result.blobs;
    },
  };
}
let singleton;
export function store() {
  return (singleton ??= createStore());
}
