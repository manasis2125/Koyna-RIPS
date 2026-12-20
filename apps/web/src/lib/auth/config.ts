import { sitePart } from "../site-part.js";

/** Auth settings, read on the server only. Null on the public site and when sign-in is not set up: every caller then fails closed. */
export interface AuthConfig {
  baseUrl: string;
  cookieSecret: string;
}

const MIN_SECRET_LENGTH = 32;

export function authConfig(env: Record<string, string | undefined> = process.env): AuthConfig | null {
  if (sitePart(env) !== "admin") return null;
  const baseUrl = env.NEON_AUTH_BASE_URL;
  const cookieSecret = env.NEON_AUTH_COOKIE_SECRET;
  if (!baseUrl || !cookieSecret || cookieSecret.length < MIN_SECRET_LENGTH) return null;
  return { baseUrl, cookieSecret };
}

/**
 * The only auth calls this site passes on to Neon Auth. Email sign-up, password sign-in and the rest are refused
 * here, so the site offers Google and nothing else. Neon Auth's own address is public, so email sign-up must also be
 * switched off in the Neon Console (docs/ADMIN_SETUP.md).
 */
const ALLOWED = new Set(["POST sign-in/social", "POST sign-out", "GET get-session"]);
export const isAllowedAuthCall = (method: string, path: string[]): boolean => ALLOWED.has(`${method} ${path.join("/")}`);
