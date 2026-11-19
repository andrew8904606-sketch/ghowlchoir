import { NextResponse, type NextRequest } from "next/server";
import generated from "./.generated/public-site.json";
import { siteForHost, publicPagePath, workspacePolicy, publicCsp } from "./lib/site-routing.mjs";

const pages: Record<string, string> = generated.pages;
const assets = new Set(generated.assets);
const workspaceCsp = process.env.CHOIR_WORKSPACE_CSP || workspacePolicy({ NODE_ENV: "production" });
// EdgeOne executes framework middleware in its Edge runtime.
// Keep middleware.ts until its adapter supports the Node-only proxy convention.
export function middleware(request: NextRequest) {
  const host = request.headers.get("host")?.toLowerCase();
  const site = siteForHost(host);
  const pathname = request.nextUrl.pathname;
  if (site === "redirect") {
    const target = new URL("https://www.ghowlchoir.top");
    target.pathname = pathname;
    target.search = request.nextUrl.search;
    return NextResponse.redirect(target, 308);
  }
  if (/^\/join\/w\/[^/]+$/.test(pathname)) {
    if (host === "www.ghowlchoir.top" || host === "www.ghowlchoir.top:443") return NextResponse.next();
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  }
  if (site === "workspace") {
    const response = NextResponse.next();
    response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    response.headers.set("Cache-Control", "private, no-store");
    // Attachment errors use a same-origin frame with their own nonce-bound CSP.
    if (!/^\/api\/resources\/[^/]+\/download$/.test(pathname))
      response.headers.set("Content-Security-Policy", workspaceCsp);
    return response;
  }
  if ((request.method === "GET" || request.method === "HEAD") && assets.has(pathname)) return NextResponse.next();
  const headers = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "private, no-store",
    "Content-Security-Policy": publicCsp,
    "X-Content-Type-Options": "nosniff",
  };
  if (!["GET", "HEAD"].includes(request.method))
    return new NextResponse(null, { status: 405, headers: { ...headers, Allow: "GET, HEAD" } });
  const page = pages[publicPagePath(pathname)];
  return new NextResponse(request.method === "HEAD" ? null : page || pages["/404.html"], {
    status: page ? 200 : 404, headers,
  });
}
