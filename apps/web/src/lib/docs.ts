/** Text for the About and API pages. Figures here are study results or API facts, kept out of .tsx. */
export const CWC_CODES = [
  { code: "HHS", field: "Reservoir level", note: "08:00 IST reading" },
  { code: "STR", field: "Storage", note: "Often not sent; then we derive it from the level" },
  { code: "FIN", field: "Inflow", note: "0 means CWC did not compute it, so we show it as missing" },
  { code: "FOL", field: "Release", note: "Leaves out the western powerhouse draw" },
] as const;

export const VALIDATION = [
  { value: "0.87", label: "NSE, derived inflow", text: "Our daily monsoon water balance against CWC's own inflow. On 3-day means it is 0.95." },
  { value: "0.79", label: "NSE, rainfall-runoff model", text: "GR4J in the 2025 and 2026 monsoons, which it was not calibrated on. KGE is 0.76." },
] as const;

export const LIMITS = [
  { title: "Few rain gauges.", text: "The model runs on ECMWF weather-model rain, scaled up because it reads too low over these hills." },
  { title: "One model for the whole catchment.", text: "Differences between the 19 sub-basins are not modelled yet." },
  { title: "Powerhouse water is not counted.", text: "The western powerhouse draw is missing from CWC releases, so inflow figures are net of it." },
  { title: "The spillway figures are unchecked.", text: "They come from design data; no gate records are public." },
  { title: "Tested after the fact only.", text: "The live forecast started in December 2026 and has not been through a monsoon." },
] as const;

export const API_ENDPOINTS = [
  { path: "/api/v1/reservoir/latest", text: "Newest CWC day: level, storage, inflow, release, flags." },
  { path: "/api/v1/reservoir/daily?from=2026-08-01&to=2026-08-31", text: "Daily history, up to 3660 days per request." },
  { path: "/api/v1/forecast/latest", text: "Newest 4-day forecast of inflow and what-if levels." },
  { path: "/api/v1/status", text: "When each CWC fetch last ran and what it found." },
  { path: "/api/reservoir/eac/lookup?level=655.2", text: "Storage and lake area at a water level." },
  { path: "/api/health", text: "Whether the service is up." },
] as const;

export const API_DESCRIPTION = "Free read-only JSON for Koyna reservoir data and the 4-day forecast.";
