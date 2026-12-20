/** Accuracy metrics for the admin pages, on top of the shared goodness-of-fit functions. */
import { compareSeries } from "@koyna/hydrology";

export interface Accuracy {
  n: number;
  rmse: number | null;
  mae: number | null;
  bias: number | null;
  pbias_pct: number | null;
  nse: number | null;
  kge: number | null;
}

/** NSE and KGE over fewer days are noise, not skill (same limit as the skill table). */
export const MIN_EFFICIENCY_N = 5;

const finite = (v: number): number | null => (Number.isFinite(v) ? v : null);

/** Forecast vs observation. Pairs with a missing side are left out, never filled. */
export function accuracy(pairs: { sim: number | null; obs: number | null }[]): Accuracy {
  const ok = pairs.filter((p): p is { sim: number; obs: number } =>
    typeof p.sim === "number" && typeof p.obs === "number" && Number.isFinite(p.sim) && Number.isFinite(p.obs));
  const n = ok.length;
  if (n === 0) return { n, rmse: null, mae: null, bias: null, pbias_pct: null, nse: null, kge: null };
  const err = ok.map((p) => p.sim - p.obs);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const sumObs = sum(ok.map((p) => p.obs));
  const enough = n >= MIN_EFFICIENCY_N;
  const c = compareSeries(ok);
  return {
    n,
    rmse: Math.sqrt(sum(err.map((e) => e * e)) / n),
    mae: sum(err.map(Math.abs)) / n,
    bias: sum(err) / n,
    pbias_pct: finite((100 * sum(err)) / sumObs),
    nse: enough ? finite(c.nse) : null,
    kge: enough ? finite(c.kge) : null,
  };
}
