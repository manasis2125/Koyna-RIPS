import "server-only";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

export interface HindcastRow {
  model: string;
  rain: string;
  leadDay: number;
  kge: number;
  nse: number;
  pbiasPct: number;
  n: number;
}

export interface RainBiasRow {
  model: string;
  leadDay: number;
  k: number;
  nTrain: number;
  nTest: number;
  testRatioRaw: number;
  testRatioCorr: number;
  testR: number;
}

export interface PrevRunSummary {
  file: string;
  model: string;
  latestDate: string;
  lead0Mm: number | null;
  lead1Mm: number | null;
  lead2Mm: number | null;
  lead3Mm: number | null;
}

export interface ForecastDiagnostics {
  hindcast: HindcastRow[];
  rainBias: RainBiasRow[];
  persistence: { leadDay: number; kge: number }[];
  prevRuns: PrevRunSummary[];
}

const PERSISTENCE_KGE = [
  { leadDay: 0, kge: 0.818 },
  { leadDay: 1, kge: 0.70 },
  { leadDay: 2, kge: 0.549 },
  { leadDay: 3, kge: 0.382 },
];

const resolveData = (rel: string) =>
  [path.resolve(process.cwd(), "../../data", rel), path.resolve(process.cwd(), "data", rel)].find((p) => existsSync(p));

export function loadForecastDiagnostics(): ForecastDiagnostics | null {
  const hindcastFile = resolveData("model/forecast_inflow_hindcast.csv");
  const biasFile = resolveData("model/forecast_rain_bias.csv");
  if (!hindcastFile && !biasFile) return null;

  const hindcast: HindcastRow[] = [];
  if (hindcastFile) {
    const lines = readFileSync(hindcastFile, "utf8").trim().split(/\r?\n/);
    for (const line of lines.slice(1)) {
      const [model, rain, leadDay, kge, nse, pbias, n] = line.split(",");
      if (!model) continue;
      hindcast.push({
        model,
        rain: rain ?? "",
        leadDay: Number(leadDay),
        kge: Number(kge),
        nse: Number(nse),
        pbiasPct: Number(pbias),
        n: Number(n),
      });
    }
  }

  const rainBias: RainBiasRow[] = [];
  if (biasFile) {
    const lines = readFileSync(biasFile, "utf8").trim().split(/\r?\n/);
    for (const line of lines.slice(1)) {
      const [model, leadDay, k, nTrain, nTest, raw, corr, r] = line.split(",");
      if (!model) continue;
      rainBias.push({
        model,
        leadDay: Number(leadDay),
        k: Number(k),
        nTrain: Number(nTrain),
        nTest: Number(nTest),
        testRatioRaw: Number(raw),
        testRatioCorr: Number(corr),
        testR: Number(r),
      });
    }
  }

  const prevRuns: PrevRunSummary[] = [];
  const prevDir = resolveData("forcing/prevruns");
  if (prevDir && existsSync(prevDir)) {
    for (const f of readdirSync(prevDir).filter((n) => n.endsWith(".csv")).sort()) {
      const lines = readFileSync(path.join(prevDir, f), "utf8").trim().split(/\r?\n/);
      if (lines.length < 2) continue;
      const num = (s: string | undefined) => (s !== undefined && s !== "" && Number.isFinite(Number(s)) ? Number(s) : null);
      let picked: string[] | null = null;
      for (let i = lines.length - 1; i >= 1; i--) {
        const cols = lines[i]!.split(",");
        if (num(cols[1]) !== null || num(cols[2]) !== null || num(cols[3]) !== null || num(cols[4]) !== null) {
          picked = cols;
          break;
        }
      }
      if (!picked) continue;
      prevRuns.push({
        file: f,
        model: f.split("_20")[0] ?? f,
        latestDate: picked[0] ?? "",
        lead0Mm: num(picked[1]),
        lead1Mm: num(picked[2]),
        lead2Mm: num(picked[3]),
        lead3Mm: num(picked[4]),
      });
    }
  }

  return {
    hindcast,
    rainBias,
    persistence: PERSISTENCE_KGE,
    prevRuns,
  };
}
