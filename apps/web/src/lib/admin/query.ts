type Param = string | string[] | undefined;

/** First value of a search parameter, or "". */
export const one = (v: Param): string => (Array.isArray(v) ? v[0] : v) ?? "";

/** Page number from the address; anything that is not a positive whole number is page 1. */
export const pageNumber = (v: Param): number => (/^[1-9]\d{0,3}$/.test(one(v)) ? Number(one(v)) : 1);

/** A whole number from the address, or the fallback. */
export const wholeNumber = (v: Param, fallback: number | null): number | null =>
  /^\d{1,4}$/.test(one(v)) ? Number(one(v)) : fallback;
