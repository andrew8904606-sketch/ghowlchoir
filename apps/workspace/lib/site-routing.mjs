import { cosOrigin } from "./cos-public.mjs";
export function siteForHost(host, env = process.env) {
  const value = (host || "").toLowerCase();
  if (value === "workspace.ghowlchoir.top" || value === "workspace.ghowlchoir.top:443") return "workspace";
  if (env.NODE_ENV !== "production" && /^(localhost|127\.0\.0\.1):(4174|4184)$/.test(value)) return "workspace";
  if (value === "ghowlchoir.top" || value === "ghowlchoir.top:443") return "redirect";
  // Preview domains show the public site; no alternate host grants workspace access.
  return "public";
}
export function publicPagePath(pathname) {
  if (pathname === "/") return "/";
  if (pathname.endsWith("/index.html")) return pathname.slice(0, -"index.html".length);
  if (pathname === "/index.html") return "/";
  return pathname.endsWith("/") || pathname.split("/").at(-1).includes(".") ? pathname : pathname + "/";
}
export function workspacePolicy(env = process.env) {
  const origin = cosOrigin(env), remote = origin ? ` ${origin}` : "";
  const evalPolicy = env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
  return `default-src 'self'; script-src 'self' 'unsafe-inline'${evalPolicy}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; worker-src 'self' blob:; connect-src 'self'${remote}; frame-src 'self'${remote}; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`;
}
export const publicCsp = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src https://player.bilibili.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
