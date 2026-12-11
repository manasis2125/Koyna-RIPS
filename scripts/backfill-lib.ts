/** Pure helpers for backfill-ffs.ts (argument parsing and the recompute decision); no I/O so they unit-test cleanly. */

export const USAGE = "usage: backfill:ffs [--force] [--no-recompute] [--codes A,B | --codes=A,B]";

export interface BackfillArgs {
  force: boolean;
  noRecompute: boolean;
  codes: string[];
}

export type ParseResult = { ok: true; args: BackfillArgs } | { ok: false; error: string };

/** Strict parse: unknown flags, unknown codes and a missing --codes value are errors (never silently widen to all codes). */
export function parseArgs(argv: string[], validCodes: readonly string[]): ParseResult {
  let force = false;
  let noRecompute = false;
  let raw: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--force") force = true;
    else if (a === "--no-recompute") noRecompute = true;
    else if (a === "--codes") {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) return { ok: false, error: "--codes needs a value" };
      raw = v;
    } else if (a.startsWith("--codes=")) raw = a.slice("--codes=".length);
    else return { ok: false, error: `unknown argument ${a.slice(0, 40)}` };
  }
  if (raw === undefined) return { ok: true, args: { force, noRecompute, codes: [...validCodes] } };
  const codes = raw.split(",").map((c) => c.trim().toUpperCase()).filter(Boolean);
  if (codes.length === 0) return { ok: false, error: "--codes needs a value" };
  const bad = codes.filter((c) => !validCodes.includes(c));
  if (bad.length > 0) return { ok: false, error: `unknown code ${bad.join(",")}` };
  return { ok: true, args: { force, noRecompute, codes: [...new Set(codes)] } };
}

export type RecomputeDecision =
  | { action: "skip"; reason: string }
  | { action: "run"; from: string; to: string };

/** Always recompute over all stored measured days (not just this process's), so a failed earlier recompute is repaired. */
export function decideRecompute(opts: { noRecompute: boolean; minDay: string | null; today: string }): RecomputeDecision {
  if (opts.noRecompute) return { action: "skip", reason: "recompute skipped (--no-recompute)" };
  if (!opts.minDay) return { action: "skip", reason: "no measured data; recompute skipped" };
  if (opts.minDay > opts.today) return { action: "skip", reason: "no measured data; recompute skipped" };
  return { action: "run", from: opts.minDay, to: opts.today };
}
