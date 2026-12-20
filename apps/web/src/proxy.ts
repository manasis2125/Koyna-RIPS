import { getAuth } from "@/lib/auth/server";
import { NextResponse, type NextRequest } from "next/server";

/**
 * First gate of the admin area: no session, no page. It also finishes the Google sign-in, which returns to /admin.
 * It does not know who is an admin: every admin page asks the API, which checks the list (lib/admin/api.ts).
 */
export default async function proxy(request: NextRequest) {
  const auth = getAuth();
  if (!auth) return NextResponse.redirect(new URL("/login", request.url));
  return auth.middleware({ loginUrl: "/login" })(request);
}

export const config = { matcher: ["/admin", "/admin/:path*"] };
