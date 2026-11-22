/** Standard hydrological goodness-of-fit metrics for simulated vs observed series. */

export interface SeriesComparison {
  n: number;
  /** Nash–Sutcliffe efficiency: 1 perfect, 0 = no better than the observed mean. */
  nse: number;
  /** Kling–Gupta efficiency (2009): 1 perfect. */
  kge: number;
  /** Pearson correlation. */
  r: number;
  /** mean(sim − obs) */
  bias: number;
  /** Σsim / Σobs */
  volumeRatio: number;
  rmse: number;
}

export function compareSeries(pairs: { sim: number; obs: number }[]): SeriesComparison {
  const n = pairs.length;
  if (n < 2) return { n, nse: NaN, kge: NaN, r: NaN, bias: NaN, volumeRatio: NaN, rmse: NaN };
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const sim = pairs.map((p) => p.sim), obs = pairs.map((p) => p.obs);
  const ms = mean(sim), mo = mean(obs);
  let sse = 0, sst = 0, cov = 0, vs = 0, vo = 0;
  for (let i = 0; i < n; i++) {
    sse += (sim[i]! - obs[i]!) ** 2;
    sst += (obs[i]! - mo) ** 2;
    cov += (sim[i]! - ms) * (obs[i]! - mo);
    vs += (sim[i]! - ms) ** 2;
    vo += (obs[i]! - mo) ** 2;
  }
  const r = cov / Math.sqrt(vs * vo);
  const alpha = Math.sqrt(vs / vo); // variability ratio
  const beta = ms / mo; // bias ratio
  return {
    n,
    nse: 1 - sse / sst,
    kge: 1 - Math.sqrt((r - 1) ** 2 + (alpha - 1) ** 2 + (beta - 1) ** 2),
    r,
    bias: ms - mo,
    volumeRatio: ms / mo,
    rmse: Math.sqrt(sse / n),
  };
}
