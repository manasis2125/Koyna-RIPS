import path from "node:path";
import type { NextConfig } from "next";

// Map tiles come straight from these two hosts; everything else the pages load is our own.
const TILES = "https://services.arcgisonline.com https://tile.openstreetmap.org";
// 'unsafe-inline': Next writes its page data as inline scripts, and a nonce would need every page checked again.
const CSP = [
  "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'", `img-src 'self' data: blob: ${TILES}`,
  "connect-src 'self'", "font-src 'self'", "worker-src 'self' blob:", "object-src 'none'", "base-uri 'self'", "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const config: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        // `next dev` needs eval for its own tooling, so the policy applies to real builds only.
        ...(process.env.NODE_ENV === "production" ? [{ key: "Content-Security-Policy", value: CSP }] : []),
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }];
  },
  // The repository has its own AGENTS.md; do not let `next dev` write another one here.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // @koyna/hydrology ships TypeScript source with ESM `.js` import suffixes, and this app uses the same style.
  // Dam constants and the storage curve are read from data/reference at run time, so ship them with the server.
  outputFileTracingRoot: path.resolve(process.cwd(), "../.."),
  outputFileTracingIncludes: { "/**": ["../../data/reference/**"] },
  // Old addresses.
  async redirects() {
    return [
      { source: "/hydraulics", destination: "/lake", permanent: false },
    ];
  },
  transpilePackages: ["@koyna/hydrology"],
  // Turbopack (the Next 16 default) cannot map `./x.js` to `./x.ts`, so dev and build run on webpack (--webpack).
  webpack(cfg: { resolve: { extensionAlias?: Record<string, string[]> } }) {
    cfg.resolve.extensionAlias = { ...cfg.resolve.extensionAlias, ".js": [".ts", ".tsx", ".js"], ".mjs": [".mts", ".mjs"] };
    return cfg;
  },
};

export default config;
