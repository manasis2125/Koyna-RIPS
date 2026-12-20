/** One call to the admin API, as a plain function so the access rules can be tested without Next. */
import { FETCH_TIMEOUT_MS } from "../api.js";
import type { AdminMeta } from "./types.js";

export type AdminResult<T> =
  | { state: "ok"; data: T; meta: AdminMeta }
  | { state: "signed_out" }
  | { state: "forbidden" }
  | { state: "error"; status: number | null; error: string };

/** The signed-in person's short-lived token; `signed_out` when there is no live session. */
export type TokenResult = { state: "ok"; token: string } | { state: "signed_out" } | { state: "error"; error: string };

interface Options { method?: "GET" | "POST" | "DELETE"; body?: unknown; baseUrl?: string; fetcher?: typeof fetch; timeoutMs?: number }

export async function adminRequest<T>(path: string, token: TokenResult, o: Options = {}): Promise<AdminResult<T>> {
  if (token.state === "signed_out") return token;
  if (token.state === "error") return { state: "error", status: null, error: token.error };
  const base = o.baseUrl ?? process.env.API_BASE_URL;
  if (!base) return { state: "error", status: null, error: "API not configured" };
  let res: Response;
  try {
    res = await (o.fetcher ?? fetch)(`${base.replace(/\/+$/, "")}/api/v1/admin${path}`, {
      method: o.method ?? "GET",
      cache: "no-store",
      headers: { Authorization: `Bearer ${token.token}`, ...(o.body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
      signal: AbortSignal.timeout(o.timeoutMs ?? FETCH_TIMEOUT_MS),
    });
  } catch {
    return { state: "error", status: null, error: "API unreachable" };
  }
  if (res.status === 401) return { state: "signed_out" };
  if (res.status === 403) return { state: "forbidden" };
  const body = await res.json().catch(() => null) as { data?: T; meta?: AdminMeta; error?: unknown } | null;
  if (!res.ok) {
    return { state: "error", status: res.status, error: typeof body?.error === "string" ? body.error : `API error (HTTP ${res.status})` };
  }
  if (!body || body.data === undefined || !body.meta) return { state: "error", status: res.status, error: "API returned an unexpected response" };
  return { state: "ok", data: body.data, meta: body.meta };
}
