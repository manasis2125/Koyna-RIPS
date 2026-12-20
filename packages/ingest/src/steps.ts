import type { Db } from "./db.js";

/** Writes what a run is doing to ops.run_step. Watching a run must never break it: every error here is swallowed. */
export interface StepLog {
  begin(step: string, runId: number): Promise<void>;
  end(status: "ok" | "failed", detail?: Record<string, unknown>, error?: string): Promise<void>;
}

export function stepLog(db: Db, process: "ingest"): StepLog {
  const key = crypto.randomUUID();
  let open: number | null = null;
  // Off after the first failure, e.g. when the database does not have the table yet.
  let off = false;
  const attempt = async (f: () => Promise<void>) => {
    if (off) return;
    try { await f(); } catch { off = true; }
  };
  return {
    begin: (step, runId) => attempt(async () => {
      const r = await db.query<{ id: number | string }>("select ops.step_begin($1, $2, $3, $4) as id", [process, key, runId, step]);
      open = Number(r.rows[0]!.id);
    }),
    end: (status, detail, error) => attempt(async () => {
      if (open === null) return;
      const id = open;
      open = null;
      await db.query("select ops.step_end($1, $2, $3::jsonb, $4)", [id, status, detail ? JSON.stringify(detail) : null, error ?? null]);
    }),
  };
}
