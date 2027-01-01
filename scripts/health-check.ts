/**
 * Health check of the live system: reads the public API, and keeps one open GitHub issue while something is wrong.
 * GitHub mails the assignee, so no other service or secret is needed. Runs in .github/workflows/health.yml.
 *
 * It judges by the results the public can see (a level, a fetch, a forecast), not by the state of each job, so it also
 * notices a failure nobody thought of. Node runs this file directly: no imports from the workspace, no build, no npm ci.
 *
 * usage: node scripts/health-check.ts            prints the problems; changes nothing without GITHUB_TOKEN
 */
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export const MAX_LEVEL_AGE_H = 50;
export const MAX_FETCH_AGE_H = 3;
/** The Worker starts the forecast at 08:20 UTC, and again at 11:20 and 12:20 for the range (apps/api/src/cron.ts). */
export const FORECAST_DUE_UTC_H = 9;
export const RANGE_DUE_UTC_H = 13;
const LOOK_BACK_DAYS = 10;

export interface Problem { key: string; text: string }
export interface Snapshot {
  /** Null when the API gave no answer; then nothing else can be judged. */
  api: null | {
    levels: { day: string; level_m: number | null }[];
    fetches: { source: string; last_ok_at: string | null }[];
    forecast: null | { run: { model_run_utc: string }; inflow: { range: unknown }[] };
  };
  apiError?: string;
}

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const utc = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;

export function findProblems(s: Snapshot, now: Date): Problem[] {
  if (!s.api) return [{ key: "api_down", text: `The public API does not answer (${s.apiError ?? "unknown error"}). Nothing else could be checked.` }];
  const t = now.getTime();
  const out: Problem[] = [];

  // A CWC day ends at 08:00 IST = 02:30 UTC, when its level is read.
  const day = s.api.levels.filter((r) => r.level_m !== null).map((r) => r.day).sort().at(-1);
  if (!day) out.push({ key: "level_old", text: `No lake level from CWC in the last ${LOOK_BACK_DAYS} days.` });
  else {
    const age = (t - Date.parse(`${day}T02:30:00Z`)) / HOUR_MS;
    if (age > MAX_LEVEL_AGE_H) out.push({ key: "level_old", text: `The newest lake level from CWC is of ${day}, ${Math.floor(age)} hours old (limit ${MAX_LEVEL_AGE_H}).` });
  }

  const ok = s.api.fetches.find((f) => f.source === "cwc-ffs")?.last_ok_at;
  if (!ok || t - Date.parse(ok) > MAX_FETCH_AGE_H * HOUR_MS) {
    out.push({ key: "fetch_stopped", text: `The hourly CWC fetch last succeeded ${ok ? `at ${utc(Date.parse(ok))}` : "never"} (limit ${MAX_FETCH_AGE_H} hours).` });
  }

  // Before today's forecast or range is due, yesterday's is the one that must exist.
  const due = (hour: number) => isoDay(now.getUTCHours() >= hour ? t : t - DAY_MS);
  const run = s.api.forecast ? isoDay(Date.parse(s.api.forecast.run.model_run_utc)) : null;
  const wanted = due(FORECAST_DUE_UTC_H);
  if (!run || run < wanted) {
    out.push({ key: "no_forecast", text: `There is no forecast for ${wanted}. The newest is ${run ? `of ${run}` : "missing"}.` });
  } else if (run <= due(RANGE_DUE_UTC_H) && !s.api.forecast!.inflow.some((d) => d.range !== null)) {
    out.push({ key: "no_range", text: `The forecast of ${run} has no uncertainty range (p10 to p90).` });
  }
  return out;
}

export const LABEL = "alert";
const BOT = "github-actions[bot]";
const MARK = /<!-- koyna-alert:([a-z_,]*) -->/;

export interface Issue { number: number; body: string | null; user: { login: string } }
export type Api = (method: string, path: string, body?: object) => Promise<unknown>;

const list = (ps: Problem[]) => ps.map((p) => `- ${p.text}`).join("\n");
const issueBody = (ps: Problem[], now: Date) => `${list(ps)}

Last checked: ${utc(now.getTime())}. This issue was opened by the health check and closes itself when everything is fine again.
What to do: [Alerts](https://manasis2125.github.io/Koyna-RIPS/operations/alerts/).

<!-- koyna-alert:${ps.map((p) => p.key).join(",")} -->`;

/** One open issue per incident. A comment (which sends a mail) only when the set of problems changes. */
export async function syncIssue(api: Api, problems: Problem[], now: Date, assignee: string): Promise<string> {
  const open = ((await api("GET", `/issues?state=open&labels=${LABEL}&per_page=100`)) as Issue[])
    .find((i) => i.user.login === BOT && MARK.test(i.body ?? ""));
  const title = `Koyna alert: ${problems.map((p) => p.key.replaceAll("_", " ")).join(", ")}`;
  if (!open) {
    if (!problems.length) return "healthy";
    await api("POST", "/issues", { title, body: issueBody(problems, now), labels: [LABEL], assignees: [assignee] });
    return "opened";
  }
  const path = `/issues/${open.number}`;
  if (!problems.length) {
    await api("POST", `${path}/comments`, { body: `Everything is fine again at ${utc(now.getTime())}.` });
    await api("PATCH", path, { state: "closed", state_reason: "completed" });
    return "closed";
  }
  const before = MARK.exec(open.body ?? "")![1]!.split(",");
  const same = before.length === problems.length && problems.every((p) => before.includes(p.key));
  await api("PATCH", path, { title, body: issueBody(problems, now) });
  if (same) return "still open";
  await api("POST", `${path}/comments`, { body: `The problems changed. Now:\n\n${list(problems)}` });
  return "updated";
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Three tries, so that one lost connection is not an alert. */
export async function getData(url: string, fetchImpl: typeof fetch = fetch, wait: (ms: number) => Promise<unknown> = sleep): Promise<unknown> {
  let error = "";
  for (let i = 0; i < 3; i++) {
    if (i) await wait(10_000 * i);
    try {
      const r = await fetchImpl(url, { signal: AbortSignal.timeout(20_000) });
      if (r.ok) return ((await r.json()) as { data: unknown }).data;
      error = `HTTP ${r.status}`;
    } catch (e) {
      error = e instanceof Error ? e.name : "error";
    }
  }
  throw new Error(error);
}

export async function snapshot(base: string, now: Date, get: (url: string) => Promise<unknown> = getData): Promise<Snapshot> {
  // One day ahead: in the evening UTC the CWC day in India is already tomorrow's date.
  const range = `from=${isoDay(now.getTime() - LOOK_BACK_DAYS * DAY_MS)}&to=${isoDay(now.getTime() + DAY_MS)}`;
  try {
    const [levels, fetches, forecast] = await Promise.all(
      [`/reservoir/daily?${range}`, "/status", "/forecast/latest"].map((p) => get(base + p)));
    return { api: { levels, fetches, forecast } as NonNullable<Snapshot["api"]> };
  } catch (e) {
    return { api: null, apiError: e instanceof Error ? e.message : "error" };
  }
}

function githubApi(repo: string, token: string): Api {
  return async (method, path, body) => {
    const r = await fetch(`https://api.github.com/repos/${repo}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "koyna-rifs-health" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Error(`GitHub HTTP ${r.status} on ${method} ${path}`);
    return r.json();
  };
}

if (import.meta.main) {
  const { API_BASE_URL, GITHUB_REPOSITORY, GITHUB_REPOSITORY_OWNER, GITHUB_TOKEN, TEST_ALERT } = process.env;
  const now = new Date();
  const problems = findProblems(await snapshot(API_BASE_URL || "https://koyna-rifs-edge.koyna-api.workers.dev/api/v1", now), now);
  if (TEST_ALERT === "true") problems.push({ key: "test", text: "This is a test alert. Nothing is wrong; the next check closes it." });
  console.log(problems.length ? list(problems) : "no problems");
  if (GITHUB_TOKEN && GITHUB_REPOSITORY && GITHUB_REPOSITORY_OWNER) {
    console.log("alert issue:", await syncIssue(githubApi(GITHUB_REPOSITORY, GITHUB_TOKEN), problems, now, GITHUB_REPOSITORY_OWNER));
  }
}
