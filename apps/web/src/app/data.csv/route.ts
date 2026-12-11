import { getDaily } from "../../lib/api.js";
import { csvFilename, toCsv } from "../../lib/csv.js";
import { parseRange, rangeWindow } from "../../lib/range.js";

/** CSV of exactly the API rows for `?range=`, same window as the page. */
export async function GET(request: Request): Promise<Response> {
  const range = parseRange(new URL(request.url).searchParams.get("range"));
  const window = rangeWindow(range, new Date());
  const r = await getDaily(window.from, window.to);
  if (!r.ok) {
    return new Response(`Data unavailable: ${r.error}\n`, {
      status: 502,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  return new Response(toCsv(r.data), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${csvFilename(window)}"`,
    },
  });
}
