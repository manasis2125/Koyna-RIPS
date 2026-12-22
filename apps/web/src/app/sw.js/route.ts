import { buildId, serviceWorkerSource } from "@/lib/pwa";

// Built once per deployment, so the cache name inside it changes with every deploy.
export const dynamic = "force-static";

export function GET(): Response {
  return new Response(serviceWorkerSource(buildId()), {
    headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache" },
  });
}
