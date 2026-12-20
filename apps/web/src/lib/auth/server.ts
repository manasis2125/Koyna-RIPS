import { createNeonAuth } from "@neon/auth/next/server";
import { authConfig } from "./config.js";

type NeonAuth = ReturnType<typeof createNeonAuth>;
let cached: NeonAuth | undefined;

/** Built on first use, so the site still builds and serves its public pages where sign-in is not set up. */
export function getAuth(): NeonAuth | null {
  const cfg = authConfig();
  if (!cfg) return null;
  return (cached ??= createNeonAuth({ baseUrl: cfg.baseUrl, cookies: { secret: cfg.cookieSecret } }));
}
