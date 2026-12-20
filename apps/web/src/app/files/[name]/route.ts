import { FILES } from "@/lib/files";
import { referenceFile } from "@/lib/koyna";

export async function GET(_: Request, { params }: { params: Promise<{ name: string }> }): Promise<Response> {
  const { name } = await params;
  const body = FILES.some((f) => f.name === name) ? referenceFile(name) : null;
  if (body === null) return new Response("No such file", { status: 404 });
  return new Response(body, {
    headers: {
      "content-type": name.endsWith(".json") ? "application/json; charset=utf-8" : "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${name}"`, "cache-control": "public, max-age=3600",
    },
  });
}
