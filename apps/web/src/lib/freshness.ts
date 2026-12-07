/** Hours since the newest CWC reading below which the data counts as current (Global Constraints). */
export const FRESH_GREEN_HOURS = 26;
/** Hours below which the data counts as delayed; anything older is stale. */
export const FRESH_AMBER_HOURS = 50;
/** Clock skew tolerated for a reading time ahead of now; further ahead is a bad timestamp, never "current". */
export const FUTURE_TOLERANCE_HOURS = 1;

const HOUR_MS = 3_600_000;

export type Freshness = "green" | "amber" | "red";

export const FRESHNESS_TEXT: Record<Freshness, string> = {
  green: "Current",
  amber: "Delayed",
  red: "Stale",
};

/**
 * Colour for the age of the newest CWC observation. Missing or unparseable time is red, never assumed fresh;
 * so is a reading more than an hour in the future (a date typo must not keep the pill green forever).
 */
export function freshness(newestObsTime: string | null, now: Date): Freshness {
  if (newestObsTime === null) return "red";
  const t = Date.parse(newestObsTime);
  if (Number.isNaN(t)) return "red";
  const hours = (now.getTime() - t) / HOUR_MS;
  if (hours < -FUTURE_TOLERANCE_HOURS) return "red";
  if (hours < FRESH_GREEN_HOURS) return "green";
  if (hours < FRESH_AMBER_HOURS) return "amber";
  return "red";
}
