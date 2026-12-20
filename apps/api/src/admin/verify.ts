/**
 * Verifies the Neon Auth token the web server sends with every admin request. A valid token only says who the
 * person is; whether that person is an admin is decided by ops.admin_user on each request (routes/admin.ts).
 */
import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from "jose";

export interface Identity {
  email: string;
  emailVerified: boolean;
}

/** Identity of a valid token, null for a bad or expired one. Throws only if the signing keys cannot be fetched. */
export type VerifyToken = (token: string) => Promise<Identity | null>;

/** `keys` is replaced in tests; by default the branch's published signing keys are fetched and cached. */
export function neonAuthVerifier(baseUrl: string, keys?: JWTVerifyGetKey): VerifyToken {
  const base = baseUrl.replace(/\/+$/, "");
  const origin = new URL(base).origin; // Neon Auth sets iss and aud to the origin, not the full URL
  const getKey = keys ?? createRemoteJWKSet(new URL(`${base}/.well-known/jwks.json`));
  return async (token) => {
    try {
      const { payload } = await jwtVerify(token, getKey, {
        issuer: origin, audience: origin, algorithms: ["EdDSA"], requiredClaims: ["exp", "sub"],
      });
      if (typeof payload.email !== "string" || payload.email === "") return null;
      return { email: payload.email.trim().toLowerCase(), emailVerified: payload.emailVerified === true };
    } catch (e) {
      // Bad signature, wrong issuer, expired, malformed, unknown key: all mean "not signed in".
      if (e instanceof errors.JOSEError && !(e instanceof errors.JWKSTimeout) && e.code !== "ERR_JOSE_GENERIC") return null;
      throw e;
    }
  };
}
