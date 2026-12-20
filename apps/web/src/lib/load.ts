import { getDaily, getEvaporation, getForecast, getRain } from "./api.js";
import { istToday } from "./format.js";
import { seasonStart } from "./overview.js";
import { rangeWindow } from "./range.js";

/** Full daily history (API maximum). Layout and pages share one cached request. */
export function loadHistory(now: Date) {
  const w = rangeWindow("all", now);
  return getDaily(w.from, w.to);
}

/** The four results every page draws from. Each can fail on its own. */
export async function loadSite() {
  const now = new Date(), june = seasonStart(istToday(now));
  const [daily, forecast, rain, evaporation] = await Promise.all([loadHistory(now), getForecast(), getRain(june), getEvaporation(june)]);
  return { now, daily, forecast, rain, evaporation };
}
