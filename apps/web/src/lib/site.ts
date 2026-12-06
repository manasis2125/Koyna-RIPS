export const SITE = {
  name: "Koyna RIFS",
  longName: "Koyna Reservoir Intelligence & Forecasting System",
  tagline: "How much water the Shivsagar reservoir holds, and how much flood water it absorbs.",
  description:
    "A public, mass-conserving monitoring and 90-hour forecasting platform for Koyna (Shivsagar) Dam, built from CWC reservoir data. Independent academic project, not an official warning service.",
  locale: "en-IN",
  /** Absolute origin used for metadata and canonical URLs. Set in production. */
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  apiBaseUrl: process.env.NEXT_PUBLIC_API_BASE_URL ?? "",
  gisBaseUrl: process.env.NEXT_PUBLIC_GIS_BASE_URL ?? "/gis",
} as const;

export const DISCLAIMER =
  "Independent academic project. Forecasts are not official warnings. For flood warnings, follow the Central Water Commission and the Government of Maharashtra.";

export const PUBLIC_NAV = [
  { href: "/", label: "Overview" },
  { href: "/forecast", label: "Forecast" },
  { href: "/rainfall", label: "Rainfall" },
  { href: "/watershed", label: "Watershed" },
  { href: "/about", label: "About" },
  { href: "/api", label: "API" },
] as const;
