/**
 * Second gate of the admin area, used by every admin page and action. It sends the signed-in person's token to the
 * API, which checks the admin list; no session goes to /login and no access goes to /no-access before any page renders.
 */
import { getAuth } from "@/lib/auth/server";
import { redirect } from "next/navigation";
import { adminRequest, type AdminResult, type TokenResult } from "./request.js";

async function currentToken(): Promise<TokenResult> {
  const auth = getAuth();
  if (!auth) return { state: "signed_out" };
  try {
    const { data, error } = await auth.token();
    if (data?.token) return { state: "ok", token: data.token };
    return !error || error.status === 401 ? { state: "signed_out" } : { state: "error", error: "Sign-in service unavailable" };
  } catch {
    return { state: "error", error: "Sign-in service unavailable" };
  }
}

type Allowed<T> = Extract<AdminResult<T>, { state: "ok" | "error" }>;

async function gated<T>(path: string, options?: Parameters<typeof adminRequest>[2]): Promise<Allowed<T>> {
  const r = await adminRequest<T>(path, await currentToken(), options);
  if (r.state === "signed_out") redirect("/login");
  if (r.state === "forbidden") redirect("/no-access");
  return r;
}

export const adminGet = <T>(path: string, timeoutMs?: number) => gated<T>(path, { timeoutMs });
export const adminSend = <T>(method: "POST" | "DELETE", path: string, body?: unknown) => gated<T>(path, { method, body });
