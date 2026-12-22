import { webManifest } from "@/lib/pwa";

// A route, not app/manifest.ts: Next would link that from every page, the admin deployment included.
export const dynamic = "force-static";

export function GET(): Response {
  return Response.json(webManifest(), { headers: { "Content-Type": "application/manifest+json" } });
}
