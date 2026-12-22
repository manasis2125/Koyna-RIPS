/**
 * The public site and the admin area are two deployments of this one app. SITE_PART says which one a server is, and
 * each refuses the other's pages. Read on the server only. Anything but the exact word "admin" means the public site,
 * so a missing or misspelt setting closes the admin area instead of opening it.
 */
export type SitePart = "public" | "admin";

export const sitePart = (env: Record<string, string | undefined> = process.env): SitePart => (env.SITE_PART === "admin" ? "admin" : "public");

const ADMIN_ROOTS = ["/admin", "/login", "/no-access", "/api/auth"] as const;
/**
 * Open map files and tables, which the admin catchment page draws too, and robots.txt, which on the admin site says
 * "stay out" (a 404 there would read as "allow all"). Both sites serve them.
 */
const SHARED_ROOTS = ["/scene", "/map", "/data", "/files", "/robots.txt"] as const;
const under = (roots: readonly string[], path: string): boolean => roots.some((r) => path === r || path.startsWith(`${r}/`));
export const isAdminPath = (path: string): boolean => under(ADMIN_ROOTS, path);

/** The "page does not exist" page. The proxy sends refused addresses here and then sees this address itself. */
export const NOT_FOUND_PATH = "/_not-found";

/** What this server does with a page address: serve it, ask for a session first, send "/" to the admin area, or 404. */
export function routeDecision(part: SitePart, path: string): "serve" | "session" | "to-admin" | "not-found" {
  if (path === NOT_FOUND_PATH) return "serve"; // refusing it would loop
  const admin = isAdminPath(path);
  if (part === "public") return admin ? "not-found" : "serve";
  if (path === "/") return "to-admin";
  if (under(SHARED_ROOTS, path)) return "serve";
  if (!admin) return "not-found";
  return path === "/admin" || path.startsWith("/admin/") ? "session" : "serve";
}
