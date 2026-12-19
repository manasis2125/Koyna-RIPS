/** Fixed site copy. Text with digits lives here, not in .tsx (see scripts/no-hardcoded-numbers.mjs). */
export const SITE = {
  name: "Koyna RIFS",
  longName: "Koyna Reservoir Monitoring & Forecasting",
  title: "Koyna RIFS — Koyna reservoir level, storage and 4-day forecast",
  description:
    "Daily level, storage, inflow and release of Koyna (Shivsagar) Dam, Maharashtra, with a 4-day inflow forecast. Independent academic project, not an official warning service.",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  /** Public address of the API, shown in the docs page only. The server reads API_BASE_URL. */
  publicApiUrl: process.env.NEXT_PUBLIC_API_BASE_URL ?? "https://koyna-rifs-edge.koyna-api.workers.dev",
  repoUrl: "https://github.com/manasis2125/Koyna-RIPS",
} as const;

export const STATION_LINE = "CWC FFS station 032-UKDPUNE";
export const SOURCE_FALLBACK = "CWC FFS 032-UKDPUNE";
export const DISCLAIMER_TEXT =
  "Not an official warning. For flood warnings follow CWC and the Maharashtra Water Resources Department.";
export const DISCLAIMER_URL = "https://ffs.india-water.gov.in/";
export const CWC_DAY_NOTE = "CWC day = 24 h ending 08:00 IST.";
export const CITATION = "Koyna RIFS (2026). Koyna reservoir water balance and inflow forecast. Data: CWC FFS 032-UKDPUNE.";
export const VALIDATION_LINE = "Derived inflow: monsoon NSE 0.87 daily, 0.95 on 3-day means, against CWC FIN.";
export const THEME_COLORS = { light: "#f8fafc", dark: "#090d16" } as const;

export const PUBLIC_NAV = [
  { href: "/", label: "Overview" },
  { href: "/forecast", label: "4-Day Forecast" },
  { href: "/hydraulics", label: "Dam & Spillway" },
  { href: "/about", label: "About & Sources" },
  { href: "/api", label: "Public API" },
] as const;
