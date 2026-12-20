/** Text for the About page. Figures here are study results or API facts, kept out of .tsx. */
export const CWC_CODES = [
  { code: "HHS", field: "Reservoir level", note: "08:00 IST reading" },
  { code: "STR", field: "Storage", note: "Often not sent; then we derive it from the level" },
  { code: "FIN", field: "Inflow", note: "0 means CWC did not compute it, so we show it as missing" },
  { code: "FOL", field: "Release", note: "Leaves out the western powerhouse draw" },
  { code: "MPS", field: "Rain at the dam", note: "24 hours to 08:30 IST, the only gauge CWC publishes here" },
] as const;

export const LIMITS = [
  { title: "Few rain gauges.", text: "The model runs on ECMWF weather-model rain, scaled up because it reads too low over these hills." },
  { title: "One model for the whole catchment.", text: "Rain is shown for each of the 19 sub-basins, but inflow is worked out for the catchment as one piece." },
  { title: "The forecast range is about weather only.", text: "It is the spread of 51 ECMWF runs. Errors in our river model come on top, and the range has not been checked against a monsoon." },
  { title: "Evaporation is worked out, not measured.", text: "No pan at the dam is public. Heat stored in the lake is left out, so October to February is probably too low." },
  { title: "Powerhouse water is not counted.", text: "The western powerhouse draw is missing from CWC releases, so inflow figures are net of it." },
  { title: "Tested after the fact only.", text: "The live forecast started in December 2026 and has not been through a monsoon." },
] as const;

export const API_DESCRIPTION = "Free read-only JSON for Koyna reservoir data and the 4-day forecast.";
