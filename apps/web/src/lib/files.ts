/** Project data people can download. Only these names are served; they are read from data/reference/ at run time. */
export const FILES = [
  { name: "koyna_reservoir_curve.csv", title: "Level, storage and area", text: "Our curve, corrected so that area times rise equals volume. Says which rows are estimated or extended.", kind: "derived" },
  { name: "koyna_eac.csv", title: "Official capacity table", text: "Level, capacity and area from the Water Resources Department, Pune.", kind: "reference" },
  { name: "koyna_lake_spread.csv", title: "Lake spread by level", text: "Area under water from 641 m to the highest flood level, from the terrain model, beside the official figure.", kind: "derived" },
  { name: "koyna_stream_flooding.csv", title: "Stream flooding by stage", text: "Land under water in each sub-basin when streams stand 0.5 to 10 m above normal (HAND). A what-if table, not a forecast.", kind: "derived" },
  { name: "koyna_subbasins.csv", title: "The 19 sub-basins", text: "Name, code, area, height, slope, curve number, time of concentration and the part under the lake.", kind: "derived" },
  { name: "koyna_hydraulics.json", title: "Spillway and outlet sizes", text: "Parameters behind the discharge curve, with their sources.", kind: "reference" },
  { name: "koyna_salient_features.json", title: "The dam", text: "Published sizes and levels of Koyna Dam.", kind: "reference" },
  { name: "subbasin_names.json", title: "Names of the sub-basins", text: "Which place each name comes from.", kind: "reference" },
] as const;
export const LAYER_FILES = [
  { href: "/data/koyna-subbasins.geojson", title: "Sub-basin outlines", text: "GeoJSON with names, areas and curve numbers.", kind: "derived" },
  { href: "/data/koyna-rivers.geojson", title: "Rivers", text: "GeoJSON of 343 river reaches above the lake with stream order, from the terrain model.", kind: "derived" },
  { href: "/data.csv?range=all", title: "Every daily reading", text: "Level, storage, inflow and release since 2017, with our derived inflow and flags.", kind: "measured" },
] as const;
