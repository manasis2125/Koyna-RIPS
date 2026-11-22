/** One row per IST date of reservoir observations (the daily FFS table). */
export interface DailyRow {
  date: string; // YYYY-MM-DD (IST)
  levelM: number | null; // HHS, 08:00
  storageMcm: number | null; // STR
  inflowCumecs: number | null; // FIN — dam-reported
  outflowCumecs: number | null; // FOL (FOU before mid-2017)
  rainMm: number | null; // MPS, 08:30
}
