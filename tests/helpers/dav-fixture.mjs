// Test-process preload only. Production code has no alternate WebDAV host or test bypass.
import { mkdir, readFile, writeFile, unlink, appendFile } from "node:fs/promises";
import path from "node:path";
const directory = process.env.CHOIR_DAV_FIXTURE;
if (directory && process.env.NODE_ENV !== "production") {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async function(input, init = {}) {
    const url = new URL(typeof input === "string" ? input : input.url || input);
    if (url.hostname !== "dav.jianguoyun.com") return originalFetch(input, init);
    const method = init.method || "GET";
    if (url.pathname === "/dav/fixture-root" && method === "PROPFIND") {
      let status = 207;
      try { status = Number(await readFile(path.join(directory, "root-error"), "utf8")); } catch {}
      return new Response(null, { status });
    }
    const key = decodeURIComponent(url.pathname).replace(/^\/dav\/fixture-root\//, "");
    if (!/^(archives|scores|handbooks)\/[a-zA-Z0-9./_-]+$/.test(key) && !["archives", "scores", "handbooks"].includes(key))
      return new Response(null, { status: 403 });
    const target = path.resolve(directory, key);
    if (!target.startsWith(path.resolve(directory) + path.sep)) return new Response(null, { status: 403 });
    await appendFile(path.join(directory, "requests.jsonl"), JSON.stringify({ method, key }) + "\n");
    if (method === "MKCOL") { await mkdir(target, { recursive: true }); return new Response(null, { status: 201 }); }
    if (method === "PUT") {
      let fail = ""; try { fail = await readFile(path.join(directory, "upload-error"), "utf8"); } catch {}
      if (fail) return new Response("upstream failure", { status: Number(fail) });
      const bytes = Buffer.from(await new Response(init.body).arrayBuffer());
      if (bytes.length !== Number(init.headers["Content-Length"])) return new Response(null, { status: 400 });
      await mkdir(path.dirname(target), { recursive: true }); await writeFile(target, bytes);
      return new Response(null, { status: 201, headers: { ETag: '"fixture"' } });
    }
    if (method === "DELETE") { try { await unlink(target); } catch {} return new Response(null, { status: 204 }); }
    let fail = ""; try { fail = await readFile(path.join(directory, "download-error"), "utf8"); } catch {}
    if (fail) return new Response("upstream failure", { status: Number(fail) });
    let bytes; try { bytes = await readFile(target); } catch { return new Response(null, { status: 404 }); }
    const headers = { "Content-Length": String(bytes.length) };
    return new Response(method === "HEAD" ? null : bytes, { headers });
  };
}
