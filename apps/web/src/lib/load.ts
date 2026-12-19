import { getDaily } from "./api.js";
import { rangeWindow } from "./range.js";

/** Full daily history (API maximum). Layout and pages share one cached request. */
export function loadHistory(now: Date) {
  const w = rangeWindow("all", now);
  return getDaily(w.from, w.to);
}
