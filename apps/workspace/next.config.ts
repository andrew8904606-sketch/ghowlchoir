import type { NextConfig } from "next";
import { workspacePolicy } from "./lib/site-routing.mjs";
const config: NextConfig = {
  // Only the public policy is embedded. Edge middleware cannot rely on the
  // Node function's runtime environment to discover the permitted COS host.
  env: { CHOIR_WORKSPACE_CSP: workspacePolicy() },
  // Keep Astro's public URLs; host routing owns canonical redirects.
  skipTrailingSlashRedirect: true,
  distDir:
    process.env.CHOIR_TEST_BUILD === "1" &&
    process.env.NODE_ENV !== "production"
      ? ".next-test"
      : ".next",
  outputFileTracingExcludes: {
    "/*": ["./.local/**", "./.env*", "./.next-test/**", "./fixtures/**"],
  },
  poweredByHeader: false,
  serverExternalPackages: ["cos-nodejs-sdk-v5", "qcloud-cos-sts", "@firecrawl/anydoc-wasm", "exceljs"],
  devIndicators: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "private, no-store" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
      { source: "/api/resources/:id/download", headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }] },
    ];
  },
};
export default config;
