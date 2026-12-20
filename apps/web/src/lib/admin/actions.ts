"use server";

import { revalidatePath } from "next/cache";
import { adminSend } from "./api.js";

export interface ChangeState { ok: boolean; message: string }

/** Both actions are public endpoints in Next, so each passes the same gate as a page (adminSend). */
export async function inviteAdmin(_prev: ChangeState | null, form: FormData): Promise<ChangeState> {
  const email = String(form.get("email") ?? "").trim();
  const name = String(form.get("name") ?? "").trim();
  const r = await adminSend<{ email: string }>("POST", "/users", { email, role: form.get("role"), ...(name ? { name } : {}) });
  if (r.state === "error") return { ok: false, message: r.error };
  revalidatePath("/admin/users");
  return { ok: true, message: `${r.data.email} can now sign in. No email was sent; tell them yourself.` };
}

export async function removeAdmin(_prev: ChangeState | null, form: FormData): Promise<ChangeState> {
  const email = String(form.get("email") ?? "");
  const r = await adminSend<{ email: string }>("DELETE", `/users/${encodeURIComponent(email)}`);
  if (r.state === "error") return { ok: false, message: r.error };
  revalidatePath("/admin/users");
  return { ok: true, message: `${r.data.email} was removed.` };
}

export async function startIngest(_prev: ChangeState | null): Promise<ChangeState> {
  const r = await adminSend<unknown>("POST", "/actions/ingest");
  if (r.state === "error") return { ok: false, message: r.error };
  revalidatePath("/admin");
  return { ok: true, message: "CWC ingest started. Its steps appear here within seconds." };
}

export async function startForecast(_prev: ChangeState | null, form: FormData): Promise<ChangeState> {
  const r = await adminSend<unknown>("POST", "/actions/forecast", { force: form.get("force") === "on" });
  if (r.state === "error") return { ok: false, message: r.error };
  revalidatePath("/admin");
  return { ok: true, message: "GitHub accepted the forecast. Its first step appears here in a minute or two." };
}
