import { FETCH_TIMEOUT_MS } from "@/lib/api";
import { liveTarget } from "@/lib/openapi";

export const dynamic = "force-dynamic";

/**
 * "Run" on the API page. Passes a documented GET to the API and returns its answer unchanged. Only endpoints in the
 * OpenAPI file and only their date parameters get through, so this cannot be used to reach anything else.
 */
export async function GET(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const target = liveTarget((await params).path, new URL(req.url).searchParams);
  if (!target) return Response.json({ error: "not a documented endpoint" }, { status: 404 });
  const base = process.env.API_BASE_URL;
  if (!base) return Response.json({ error: "API not configured" }, { status: 502 });
  try {
    const r = await fetch(base.replace(/\/+$/, "") + target, { cache: "no-store", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    return new Response(await r.arrayBuffer(), {
      status: r.status, headers: { "content-type": r.headers.get("content-type") ?? "application/json", "cache-control": "no-store" },
    });
  } catch {
    return Response.json({ error: "the API did not answer" }, { status: 502 }); // never the upstream address
  }
}
