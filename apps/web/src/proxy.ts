import { getAuth } from "@/lib/auth/server";
import { NOT_FOUND_PATH, routeDecision, sitePart } from "@/lib/site-part";
import { NextResponse, type NextRequest } from "next/server";

/**
 * First gate, before any page. It keeps the public site and the admin area apart (lib/site-part.ts), and in the admin
 * area lets nobody past without a session. It also finishes the Google sign-in, which returns to /admin.
 * It does not know who is an admin: every admin page asks the API, which checks the list (lib/admin/api.ts).
 */
export default async function proxy(request: NextRequest) {
  switch (routeDecision(sitePart(), request.nextUrl.pathname)) {
    case "serve": return NextResponse.next();
    case "not-found": return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url), { status: 404 });
    case "to-admin": return NextResponse.redirect(new URL("/admin", request.url));
    case "session": {
      const auth = getAuth();
      if (!auth) return NextResponse.redirect(new URL("/login", request.url));
      return auth.middleware({ loginUrl: "/login" })(request);
    }
  }
}

// Everything except the build's own scripts, styles and fonts, and the icon.
export const config = { matcher: ["/((?!_next/static/|_next/image|icon.svg).*)"] };
