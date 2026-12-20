import { isAllowedAuthCall } from "@/lib/auth/config";
import { getAuth } from "@/lib/auth/server";

type Context = { params: Promise<{ path: string[] }> };

async function handle(request: Request, context: Context): Promise<Response> {
  const { path } = await context.params;
  if (!isAllowedAuthCall(request.method, path)) return Response.json({ error: "not found" }, { status: 404 });
  const auth = getAuth();
  if (!auth) return Response.json({ error: "sign-in is not set up" }, { status: 503 });
  const handlers = auth.handler();
  return request.method === "GET" ? handlers.GET(request, context) : handlers.POST(request, context);
}

export { handle as GET, handle as POST };
