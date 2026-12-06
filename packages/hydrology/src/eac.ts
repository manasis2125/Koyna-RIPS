/**
 * Elevation–Area–Capacity (EAC) curve for a reservoir.
 *
 * Units: elevation m, capacity MCM (10^6 m³), area km².
 * Useful identity: km² × m = 10^6 m³ = 1 MCM, so dV/dh [MCM/m] equals the area A [km²].
 */

export interface EacRow {
  elevation: number; // m
  capacity: number; // MCM
  area: number; // km²
}

export const MCM_PER_TMC = 28.316846592; // 1 TMC (thousand million cubic feet) in MCM

export class EacCurve {
  readonly rows: readonly EacRow[];

  constructor(rows: EacRow[], readonly label: string) {
    if (rows.length < 2) throw new Error(`${label}: EAC curve needs at least 2 rows`);
    for (let i = 1; i < rows.length; i++) {
      const p = rows[i - 1]!, c = rows[i]!;
      if (!(c.elevation > p.elevation)) throw new Error(`${label}: elevation not increasing at row ${i + 1} (${c.elevation} m)`);
      if (!(c.capacity > p.capacity)) throw new Error(`${label}: capacity not increasing at ${c.elevation} m`);
      if (!(c.area > 0)) throw new Error(`${label}: non-positive area at ${c.elevation} m`);
    }
    this.rows = rows;
  }

  /** Parse a CSV with header `elevation_m,capacity_mcm,area_km2` (column order fixed). */
  static fromCsv(text: string, label: string): EacCurve {
    const lines = text.trim().split(/\r?\n/);
    const rows = lines.slice(1).filter((l) => l.trim()).map((line, i) => {
      const [elevation, capacity, area] = line.split(",").map((s) => Number(s.trim()));
      if (![elevation, capacity, area].every((n) => Number.isFinite(n))) {
        throw new Error(`${label}: bad numeric value on line ${i + 2}: "${line}"`);
      }
      return { elevation: elevation!, capacity: capacity!, area: area! };
    });
    return new EacCurve(rows, label);
  }

  get minElevation(): number { return this.rows[0]!.elevation; }
  get maxElevation(): number { return this.rows.at(-1)!.elevation; }

  inRange(elevation: number): boolean {
    return elevation >= this.minElevation && elevation <= this.maxElevation;
  }

  /** Storage (MCM) at a water level. Linear interpolation between table rows. */
  capacityAt(elevation: number): number {
    return this.interp(elevation, "elevation", "capacity");
  }

  /** Water-spread area (km²) at a water level. */
  areaAt(elevation: number): number {
    return this.interp(elevation, "elevation", "area");
  }

  /** Water level (m) for a given storage (MCM) — inverse lookup. */
  elevationAt(capacity: number): number {
    return this.interp(capacity, "capacity", "elevation");
  }

  private interp(x: number, xKey: keyof EacRow, yKey: keyof EacRow): number {
    const rows = this.rows;
    const lo = rows[0]![xKey], hi = rows.at(-1)![xKey];
    if (!(x >= lo && x <= hi)) {
      throw new RangeError(`${this.label}: ${xKey} ${x} outside curve range ${lo}–${hi}`);
    }
    // binary search for the bracketing interval
    let a = 0, b = rows.length - 1;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (rows[m]![xKey] <= x) a = m; else b = m;
    }
    const r0 = rows[a]!, r1 = rows[b]!;
    const t = (x - r0[xKey]) / (r1[xKey] - r0[xKey]);
    return r0[yKey] + t * (r1[yKey] - r0[yKey]);
  }
}

/**
 * Build a physically consistent curve from the official table:
 * capacity is the trapezoidal integral of the tabulated area (so dV/dh = A exactly),
 * shifted by a constant chosen to minimise the squared difference from the official capacity.
 *
 * Why: in the Koyna table the official capacity column has local slope errors of up to ±25%
 * against the area column (see scripts/qc_eac.mjs). Inflow back-calculation uses dS/dt, so it
 * needs a curve whose slope is right; the official curve stays the reference for reported storage.
 */
export function buildConsistentCurve(official: EacCurve): { curve: EacCurve; maxDeviationMcm: number } {
  const rows = official.rows;
  const integrated: number[] = [0];
  for (let i = 1; i < rows.length; i++) {
    const p = rows[i - 1]!, c = rows[i]!;
    integrated.push(integrated[i - 1]! + ((p.area + c.area) / 2) * (c.elevation - p.elevation));
  }
  const offset = rows.reduce((s, r, i) => s + (r.capacity - integrated[i]!), 0) / rows.length;
  let maxDeviationMcm = 0;
  const smoothed = rows.map((r, i) => {
    const capacity = integrated[i]! + offset;
    maxDeviationMcm = Math.max(maxDeviationMcm, Math.abs(capacity - r.capacity));
    return { elevation: r.elevation, capacity, area: r.area };
  });
  return { curve: new EacCurve(smoothed, `${official.label} (area-consistent)`), maxDeviationMcm };
}

export interface ReservoirCurves {
  /** Official table — use for reported storage, TMC, percentages. */
  official: EacCurve;
  /**
   * Mass-consistent curve (area = dV/dh exactly) — use for every mass-balance calculation:
   * storage changes, rain on and evaporation from the lake surface, level-pool routing.
   */
  consistent: EacCurve;
  /** Largest |consistent − official| storage difference over the official table's range, MCM. */
  consistentMaxDeviationMcm: number;
}

/**
 * @param massConsistent the fitted curve from data/reference/koyna_reservoir_curve.csv
 *   (scripts/build_reservoir_curve.py: area derived from capacity, extended MDDL → top of bund).
 *   If omitted, falls back to integrating the official area column — NOT recommended for Koyna:
 *   that column is ~7.5% below the salient water spread at FRL.
 */
export function buildReservoirCurves(official: EacCurve, massConsistent?: EacCurve): ReservoirCurves {
  if (!massConsistent) {
    const { curve, maxDeviationMcm } = buildConsistentCurve(official);
    return { official, consistent: curve, consistentMaxDeviationMcm: maxDeviationMcm };
  }
  let maxDeviationMcm = 0;
  for (const r of official.rows) {
    if (massConsistent.inRange(r.elevation)) {
      maxDeviationMcm = Math.max(maxDeviationMcm, Math.abs(massConsistent.capacityAt(r.elevation) - r.capacity));
    }
  }
  return { official, consistent: massConsistent, consistentMaxDeviationMcm: maxDeviationMcm };
}
