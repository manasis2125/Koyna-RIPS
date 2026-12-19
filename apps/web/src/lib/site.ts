export const SITE = {
  name: "Koyna RIFS",
  longName: "Koyna Reservoir Monitoring & Forecasting",
  tagline: "Clear, verified data on how much water Koyna Dam holds and how much monsoon flood water it absorbs.",
  description:
    "Public reservoir monitoring and 90-hour inflow forecasting platform for Koyna (Shivsagar) Dam, Maharashtra. Independent academic project, not an official warning service.",
  locale: "en-IN",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  apiBaseUrl: process.env.NEXT_PUBLIC_API_BASE_URL ?? "",
  gisBaseUrl: process.env.NEXT_PUBLIC_GIS_BASE_URL ?? "/gis",
} as const;

export const DISCLAIMER =
  "Independent academic project. Not an official flood warning service. For official alerts, follow the Central Water Commission and the Government of Maharashtra.";

export const PUBLIC_NAV = [
  { href: "/", label: "Overview" },
  { href: "/forecast", label: "90-Hour Forecast" },
  { href: "/rainfall", label: "Catchment Rainfall" },
  { href: "/watershed", label: "Watershed Map" },
  { href: "/hydraulics", label: "Dam & Spillway" },
  { href: "/about", label: "About & Sources" },
  { href: "/api", label: "Public API" },
] as const;
