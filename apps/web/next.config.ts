import path from "node:path";
import type { NextConfig } from "next";

const repoRoot = path.resolve(process.cwd(), "../..");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The reference data (dam constants, reservoir curve) is read from the repo root at runtime, so it has
  // to be traced into the server bundle. Raw CWC observations are never traced: they are git-ignored and
  // only read from a local checkout during development.
  outputFileTracingRoot: repoRoot,
  outputFileTracingIncludes: {
    "/**": ["../../data/reference/**", "../../data/gis/web/**"],
  },
  transpilePackages: ["@koyna/observability"],
};

export default nextConfig;
