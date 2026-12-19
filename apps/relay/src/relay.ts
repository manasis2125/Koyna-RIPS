/**
 * CWC FFS relay core. CWC does not answer Cloudflare or GitHub servers but does answer Vercel's Mumbai region,
 * so the hourly Worker asks this function instead of asking CWC. It is not a general proxy: one station, known
 * codes, a short window, and only for callers that hold the shared secret. It stores nothing.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { FFS_INGEST_CODES, fetchSeries, type FfsRecord } from "@koyna/sources";

export type RelayFetcher = (
  code: string,
  opts: { since: string; timeoutMs: number },
) => Promise<{ records: FfsRecord[]; skipped: number }>;

export interface RelayRequest {
  method?: string;
  /** Path and query, as Node gives it. */
  url?: string;
  authorization?: string;
}

export interface RelayReply {
  status: number;
  body: { records: FfsRecord[]; skipped: number } | { error: string };
}

const MIN_SECRET_LENGTH = 32;
/** The Worker asks for 10 days. The cap keeps a reply far below Vercel's response size limit. */
const MAX_WINDOW_DAYS = 31;
const DAY_MS = 86_400_000;
/** Below the function's 60 s limit, so a slow CWC gives a clear error and not a killed function. */
const CWC_TIMEOUT_MS = 45_000;
const SINCE_RE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/;

const digest = (s: string) => createHash("sha256").update(s).digest();

function authorised(header: string | undefined, secret: string): boolean {
  // Hash both sides: timingSafeEqual needs equal lengths.
  return header !== undefined && timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}

/** CWC's HTTP status is useful to the caller; any other message could carry hosts or addresses, so only its class name leaves. */
function cwcError(e: unknown): string {
  if (!(e instanceof Error)) return "cwc: Error";
  const http = /HTTP \d{3}$/.exec(e.message);
  return `cwc: ${http ? http[0] : e.name}`;
}

export async function relay(
  req: RelayRequest,
  secret: string | undefined,
  { fetcher = fetchSeries, now = new Date() }: { fetcher?: RelayFetcher; now?: Date } = {},
): Promise<RelayReply> {
  // A missing or weak secret closes the relay instead of opening it.
  if (!secret || secret.length < MIN_SECRET_LENGTH) return { status: 503, body: { error: "relay not configured" } };
  if (!authorised(req.authorization, secret)) return { status: 401, body: { error: "unauthorised" } };
  if (req.method !== "GET") return { status: 405, body: { error: "GET only" } };

  const query = new URL(req.url ?? "/", "http://relay").searchParams;
  const code = query.get("code") ?? "";
  const since = query.get("since") ?? "";
  if (!(FFS_INGEST_CODES as readonly string[]).includes(code)) return { status: 400, body: { error: "unknown code" } };
  // `since` is IST wall clock, like every CWC time.
  const sinceMs = SINCE_RE.test(since) ? Date.parse(`${since}+05:30`) : NaN;
  if (Number.isNaN(sinceMs)) return { status: 400, body: { error: "bad since" } };
  if (now.getTime() - sinceMs > MAX_WINDOW_DAYS * DAY_MS) return { status: 400, body: { error: "window too long" } };

  try {
    // fetchSeries keeps time, code, value and QC flag only: the operator's IP address never leaves this function.
    const { records, skipped } = await fetcher(code, { since, timeoutMs: CWC_TIMEOUT_MS });
    return { status: 200, body: { records, skipped } };
  } catch (e) {
    return { status: 502, body: { error: cwcError(e) } };
  }
}
