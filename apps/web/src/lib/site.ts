/** Fixed site copy. Text with digits lives here, not in .tsx (see scripts/no-hardcoded-numbers.mjs). */
export const SITE = {
  name: "Koyna RIFS",
  longName: "Koyna Reservoir Monitoring & Forecasting",
  title: "Koyna reservoir: inflow, level and 4-day forecast | Koyna RIFS",
  description:
    "Daily level, storage, inflow and release of Koyna (Shivsagar) Dam, Maharashtra, with a 4-day inflow forecast. Independent academic project, not an official warning service.",
  /** Address of the public site, also on the admin deployment, which links back to it. */
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  /** Public address of the API, shown in the docs page only. The server reads API_BASE_URL. */
  publicApiUrl: process.env.NEXT_PUBLIC_API_BASE_URL ?? "https://koyna-rifs-edge.koyna-api.workers.dev",
  repoUrl: "https://github.com/manasis2125/Koyna-RIPS",
} as const;

export const STATION_LINE = "CWC FFS station 032-UKDPUNE";
export const DISCLAIMER_TEXT =
  "Not an official warning. For flood warnings follow CWC and the Maharashtra Water Resources Department.";
export const DISCLAIMER_URL = "https://ffs.india-water.gov.in/";
export const LEVEL_TIME = "08:00 IST";
export const FORECAST_DAY_HEAD = "Day ending 08:00";
/** API name of the ECMWF model with the 9 km grid. */
export const HRES = { model: "ecmwf_ifs", text: " HRES (9 km grid)" } as const;
export const CWC_CREDIT = "Measured readings: Central Water Commission (CWC) Flood Forecasting System. Derived values and forecasts: Koyna RIFS.";
export const DATASET_USAGE =
  "CWC readings belong to the Central Water Commission and are not covered by this project's licenses. Our derived values, forecasts and docs are CC BY 4.0; code is MIT.";
export const CWC_DAY_NOTE = "CWC day = 24 h ending 08:00 IST.";
/** Stream rise used in the table of sub-basins, m. */
export const TABLE_STAGE_M = 3;
/** Height exaggeration of the 3D map. */
export const STEEPER = 2.2;
export const CITATION = "Koyna RIFS (2026). Koyna reservoir water balance and inflow forecast. Data: CWC FFS 032-UKDPUNE.";
export const VALIDATION_LINE = "Derived inflow: monsoon NSE 0.87 daily, 0.95 on 3-day means, against CWC FIN.";
export const THEME_COLORS = { light: "#e6eded", dark: "#0c1817" } as const;

export const PUBLIC_NAV = [
  { href: "/", label: "Dashboard" }, { href: "/rain", label: "Rain" }, { href: "/rivers", label: "Rivers" }, { href: "/lake", label: "Lake" },
  { href: "/forecast", label: "Forecast" }, { href: "/years", label: "Years" }, { href: "/about", label: "The project" }, { href: "/api", label: "Data and API" },
] as const;

/** Installable app (PWA) of the public site. */
export const PWA = { shortName: "Koyna RIFS" } as const;
/** Public chapter pages, in reading order; the sitemap lists exactly these. */
export const PUBLIC_CHAPTERS = ["/", "/rain", "/rivers", "/lake", "/forecast", "/years", "/about", "/api"] as const;
/** Maintainer documentation (GitHub Pages). */
export const DOCS_URL = "https://manasis2125.github.io/Koyna-RIPS/";
export const AUTHORS = ["Satwik Kamlakar Udupi", "Manasi Sutar"] as const;
export const OFFLINE_COPY = {
  title: "You are offline",
  body: "This device has no connection, so no figures are shown: an old reading must never look like the current one.",
  next: "Reconnect and the site loads the latest CWC reading and forecast again.",
  link: "Try again",
} as const;
