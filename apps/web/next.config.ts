import path from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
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
