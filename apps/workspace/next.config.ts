import type { NextConfig } from "next";
const config: NextConfig = {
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
  serverExternalPackages: ["cos-nodejs-sdk-v5", "qcloud-cos-sts"],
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
