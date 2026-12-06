import { NextResponse, type NextRequest } from "next/server";

/**
 * Route guard for the official and admin areas (Next.js 16 "proxy" convention, formerly `middleware`).
 *
 * This is a redirect, not authentication: it only checks that a session cookie exists. The real check is
 * server-side against Neon Auth plus Postgres RLS on every page and API route (AGENTS.md rule 8). Until
 * Neon Auth is wired, no cookie is ever issued, so these routes are unreachable — which is the correct
 * state. `KOYNA_DEV_BYPASS=1` exists for local UI work and is ignored in production.
 */
export default function proxy(request: NextRequest) {
  const devBypass = process.env.KOYNA_DEV_BYPASS === "1" && process.env.NODE_ENV !== "production";
  if (devBypass) return NextResponse.next();

  const hasSession = Boolean(request.cookies.get("koyna_session")?.value);
  if (hasSession) return NextResponse.next();

  const url = request.nextUrl.clone();
  const next = `${request.nextUrl.pathname}${request.nextUrl.search}`;
  url.pathname = "/login";
  url.search = "";
  url.searchParams.set("next", next);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/admin/:path*", "/portal/:path*"],
};
