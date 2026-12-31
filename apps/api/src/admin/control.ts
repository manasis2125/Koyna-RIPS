/** What the admin area can start and check outside the database. Everything here is built in index.ts from the Worker's settings. */
import { safeErrorTag } from "@koyna/ingest";

/** A missing action is shown as "not connected" instead of failing when pressed. */
export interface AdminActions {
  /** The CWC ingest. It is not awaited: the request that started it keeps it alive. */
  ingest?: () => Promise<void>;
  /** Asks GitHub to start the forecast workflow. Throws when GitHub refuses. */
  forecast?: (force: boolean) => Promise<void>;
}

export interface OutsideCheck { name: string; what: string; run: () => Promise<void> }
export interface CheckResult { name: string; what: string; kind: "own" | "outside"; ok: boolean; status: number | null; ms: number; note: string | null }

/** Public endpoints whose answers the site depends on. */
export const OWN_ENDPOINTS = [
  { path: "/api/health", what: "Worker answers" },
  { path: "/api/v1/reservoir/latest", what: "Newest lake reading" },
  { path: "/api/v1/reservoir/daily", what: "Daily history" },
  { path: "/api/v1/forecast/latest", what: "Newest forecast" },
  { path: "/api/v1/rain/daily", what: "Rain history" },
  { path: "/api/v1/status", what: "Ingest status" },
] as const;

export async function checkOwn(path: string, what: string, call: (path: string) => Promise<Response>): Promise<CheckResult> {
  const t = Date.now();
  try {
    const r = await call(path);
    await r.arrayBuffer();
    return { name: path, what, kind: "own", ok: r.ok, status: r.status, ms: Date.now() - t, note: null };
  } catch (e) {
    return { name: path, what, kind: "own", ok: false, status: null, ms: Date.now() - t, note: safeErrorTag(e) };
  }
}

export async function checkOutside(c: OutsideCheck): Promise<CheckResult> {
  const t = Date.now();
  try {
    await c.run();
    return { name: c.name, what: c.what, kind: "outside", ok: true, status: null, ms: Date.now() - t, note: null };
  } catch (e) {
    return { name: c.name, what: c.what, kind: "outside", ok: false, status: null, ms: Date.now() - t, note: safeErrorTag(e) };
  }
}

/** Starts a workflow in .github/workflows. The token needs "Actions: write" on this one repository and nothing else. */
export function githubWorkflow(repo: string, token: string, file: string, fetchImpl: typeof fetch = fetch) {
  return async (inputs: Record<string, string> = {}) => {
    const r = await fetchImpl(`https://api.github.com/repos/${repo}/actions/workflows/${file}/dispatches`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "koyna-rifs-worker",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ref: "main", inputs }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) throw new Error(`GitHub HTTP ${r.status}`);
  };
}
