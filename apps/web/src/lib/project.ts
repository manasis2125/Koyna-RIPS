/** Text of the project page. Figures are study results or published sizes, kept out of .tsx. Sources: docs/, studies/. */
export const STORY = [
  "Koyna Dam in Satara district holds back the Shivsagar lake. Every monsoon the question is the same: how much water is coming, how full is the lake, and how much of the flood can it keep?",
  "The Central Water Commission publishes a level and a release once a day. This project turns those readings into a full account of the water, adds a model of the catchment, and forecasts inflow and level four days ahead.",
  "It is an academic project by one person, made so that the public and journalists can see, check and quote the numbers.",
] as const;

export interface Step { title: string; text: string; formula?: string; result?: string }
export const METHOD: readonly Step[] = [
  { title: "Read the dam", text: "Every hour we ask the CWC Flood Forecasting System for station 032-UKDPUNE: level, storage, inflow, release and rain at the dam. New values are added, never overwritten. A missing reading stays missing.", result: "Daily record since 2017" },
  { title: "Fix the storage curve", text: "In the official table the area does not match the rise in volume, so a water balance built on it cannot close. We rebuilt the curve so that area times rise equals volume.", formula: "A(h) = dV / dh", result: "Official area is about 7.5% too small" },
  { title: "Work out the inflow", text: "What came in is the change in storage plus what was let out. CWC often leaves inflow at zero, meaning it was not computed; then this figure stands in. If it comes out below zero we show it and flag it.", formula: "Inflow = change in storage + release", result: "NSE 0.87 daily, 0.95 over 3 days, against CWC’s own inflow" },
  { title: "Divide the catchment", text: "From the Copernicus 30 m terrain model we let every cell drain downhill and kept what ends at the dam wall: 902 km², against 892 km² in the official record. Soil and land cover give each of the 19 sub-basins a curve number, which says how readily rain runs off.", result: "19 sub-basins, 343 stream reaches, 351 km of streams above the lake" },
  { title: "Find the rain", text: "Only one rain gauge, at the dam, is public. So rain comes from the ECMWF weather model at grid points over every sub-basin. Compared with the water that reached the lake it is too low, so it is scaled by one factor found in calibration.", formula: "Rain used = 1.49 × ECMWF rain", result: "Without it, 1.09 to 1.48 times more water ran off than fell" },
  { title: "Turn rain into inflow", text: "GR4J, a daily rainfall and runoff model, keeps a soil store and a routing store for the catchment. It was fitted on the monsoons of 2019 to 2024 and tested on 2025 and 2026, which it had not seen. Water in always equals water out plus what is stored.", result: "KGE 0.76, NSE 0.79 in the test monsoons" },
  { title: "Take off evaporation", text: "FAO-56 gives what the land and plants use. Penman’s formula gives what leaves the lake surface, from ECMWF temperature, humidity, wind and sun.", result: "Shown on the dashboard as derived" },
  { title: "Forecast four days", text: "Each day the 00 UTC run of ECMWF’s 9 km model is corrected for each day ahead and put through GR4J. Fifty-one ensemble runs give the range. The level is then worked out for two cases: the last release continues, or nothing is released.", formula: "Correction 1.49, 1.50, 1.60 and 1.50 for days 1 to 4", result: "Fitted on one monsoon; to be refitted before 2027" },
  { title: "Map the lake", text: "Starting from the lake in the terrain model, water is let rise cell by cell through ground it can reach, with the dam as a wall. That gives the land under water at any level from 641 m up.", result: "141 km² at full on the terrain, against 115 km² published" },
  { title: "Find the land that floods", text: "HAND gives the height of each cell above the stream it drains to. Raise the streams and every cell lower than the rise goes under. All streams rise alike, so this is a what-if picture and not a forecast.", formula: "Under water where HAND ≤ rise of the stream", result: "12 km² beside the streams at a rise of 3 m" },
  { title: "Rate the spillway", text: "The flow over six fully open gates follows from their published sizes. No gate record is public, so this has not been checked.", formula: "Q = C · b · H^1.5", result: "5,500 m³/s at the design head of 11.04 m" },
] as const;

export const WORK = [
  { part: "CWC readings", what: "Hourly reader, 10 years of daily history, checks for typing errors", state: "Live" },
  { part: "Water balance", what: "Corrected storage curve, derived inflow, validation against CWC", state: "Live" },
  { part: "Catchment study", what: "Terrain, catchment boundary, 19 sub-basins, rivers, curve numbers, lake spread, HAND", state: "Done" },
  { part: "Rain studies", what: "ECMWF, GFS and IMD rain compared for this catchment", state: "Done" },
  { part: "Runoff model", what: "GR4J for the whole catchment, calibrated and tested", state: "Live" },
  { part: "Forecast", what: "Four days of rain, inflow, level and range", state: "Live, not yet tested by a monsoon" },
  { part: "Dam hydraulics", what: "Spillway, river outlet and lake routing", state: "Built, not validated" },
  { part: "Public website and API", what: "Dashboard, 3D map, documentation and open data", state: "This site" },
  { part: "Model for each sub-basin", what: "Inflow from each of the 19 sub-basins, and stream heights worked out from it", state: "Planned" },
] as const;

export const CREDITS = "Place names and the dam line are © OpenStreetMap contributors (ODbL). Terrain is Copernicus DEM GLO-30, © DLR and Airbus, provided by the EU and ESA.";

export const FINDINGS = [
  { value: "0.95", label: "NSE, derived inflow over 3 days", text: "Against CWC’s own monsoon inflow. Daily it is 0.87." },
  { value: "0.79", label: "NSE, rainfall and runoff model", text: "In monsoons 2025 and 2026, which it was not fitted on. KGE is 0.76." },
  { value: "1.49", label: "Rain multiplier", text: "ECMWF rain reads too low over these hills; this factor makes the water add up." },
  { value: "22–42%", label: "Of gauge rain seen by the IMD grid", text: "Its 0.25° cells miss the crest of the Western Ghats, so we use it for timing only." },
] as const;
