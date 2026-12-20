/** Fixed admin copy and display constants. Text with digits lives here, not in .tsx. */
import { MISSING, num } from "../format.js";

export const ADMIN_NAV = [
  { href: "/admin", label: "System" },
  { href: "/admin/runs", label: "Runs" },
  { href: "/admin/accuracy", label: "Accuracy" },
  { href: "/admin/parameters", label: "Parameters" },
  { href: "/admin/apis", label: "APIs" },
  { href: "/admin/database", label: "Database", staff: true },
  { href: "/admin/catchment", label: "Catchment" },
  { href: "/admin/data", label: "Data" },
  { href: "/admin/users", label: "People", staff: true },
  { href: "/admin/project", label: "Project" },
] as { href: string; label: string; staff?: true }[];

export const ROLE_NAME = { system_admin: "System admin", admin: "Admin", official: "Official (read only)", blocked: "Blocked" } as const;
export const ROLE_NOTES = [
  { role: ROLE_NAME.system_admin, can: "Everything, including adding and removing admins" },
  { role: ROLE_NAME.admin, can: "Starts the CWC ingest and the forecast, adds and removes officials" },
  { role: ROLE_NAME.official, can: "Reads the system, runs, accuracy, parameters and data. No controls, no database queries, no log and no list of people" },
] as const;
/** The project's people. Their email addresses are never kept in this public repository. */
export const PROJECT_PEOPLE = [
  { name: "Satwik Udupi", role: "Developer and system admin" },
  { name: "Manasi Sutar", role: "Admin" },
] as const;
export const OFFICIAL_RULE =
  "Central Water Commission (cwc.gov.in) and Maharashtra Water Resources Department (wrd.maharashtra.gov.in, or an address ending in wrd@maharashtra.gov.in) can sign in without an invitation, read only. Officers with another address, such as nic.in, need an invitation.";

/** Live figures: every 15 s, for 10 minutes. */
export const LIVE_MS = 15_000;
export const LIVE_TIMES = 40;
export const HEALTH_TIMEOUT_MS = 25_000;
export const LOG_SOURCES = ["all", "ingest", "forecast", "api", "admin"] as const;
const CLOCK = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });
export const formatClock = (t: string) => CLOCK.format(new Date(t)).replace(",", "");
export const LAST_DAY = "Last 24 hours";
export const MATRIX_SCALE = { flow: 150, level: 1 } as const;
export const BACKUP_TEXT =
  "Neon keeps a history of the database and can restore it to an earlier moment; how far back depends on the plan. This system does not read that setting and makes no backup copies of its own. Check it in the Neon console.";

export const INPUT_CLASS =
  "mt-1 block h-9 w-full rounded-md border border-input bg-card px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
export const SELECT_CLASS = "mt-1 block h-9 rounded-md border border-input bg-card px-2 text-sm";
export const WEEK_HEADING = "Runs, last 7 days";
export const NSE_3DAY_HEADING = "NSE, 3-day mean";
export const SCORE_DIGITS = { flow: 1, level: 3, efficiency: 2, pct: 1 } as const;
export const ACCURACY_WINDOWS = [
  { days: 30, label: "30 days" }, { days: 120, label: "120 days" }, { days: 365, label: "1 year" }, { days: 3660, label: "All" },
] as const;
export const DEFAULT_WINDOW = 365;
export const STAGE_NOTE =
  "KGE and PBIAS are left out for stage: levels near 640 m make both look almost perfect whatever the error. Read RMSE, MAE and NSE instead.";
export const CALIBRATION_STAGE_NOTE = "Stage RMSE for the calibration period does not exist yet: the level routing back-test has not been done.";
export const PCT_DETERMINISTIC = -1;

const KIB = 1024;
export function bytes(v: number | null): string {
  if (v === null) return MISSING;
  const units = ["B", "KB", "MB", "GB"];
  let i = 0, x = v;
  while (x >= KIB && i < units.length - 1) { x /= KIB; i++; }
  return `${num(x, i === 0 ? 0 : 1)} ${units[i]}`;
}

export function duration(from: string | null, to: string | null): string {
  if (!from || !to) return MISSING;
  const s = (Date.parse(to) - Date.parse(from)) / 1000;
  return Number.isFinite(s) ? seconds(s) : MISSING;
}
export function seconds(s: number | null): string {
  if (s === null) return MISSING;
  return s < 60 ? `${num(s, 1)} s` : `${num(s / 60, 1)} min`;
}

export const quantileName = (q: number) => (q === PCT_DETERMINISTIC ? "Main" : `p${q}`);
export const PLAN_LABELS: Record<string, string> = { current_release: "Current release held", no_spill: "No release" };

/** A value inside a run's JSON, shortened for a table cell. */
export function jsonText(v: unknown): string {
  if (v === null || v === undefined) return MISSING;
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

export const PROJECT_ROWS = [
  { name: "Reservoir data", value: "CWC FFS station 032-UKDPUNE, fetched hourly", label: "measured" },
  { name: "Derived inflow", value: "Water balance wb-1.0, net of the western powerhouse draw", label: "derived" },
  { name: "Inflow forecast", value: "ECMWF IFS 0.25° rain, bias-corrected, into lumped daily GR4J; 4 CWC days", label: "forecast" },
  { name: "Level forecast", value: "Level-pool routing hyd-1.0, all gates closed; what-if levels, not operator predictions", label: "forecast" },
] as const;
export const PROJECT_LIMITS = [
  "Runoff per sub-basin does not exist yet: the model treats the catchment as one unit.",
  "There is no rain-gauge network in the project; CWC gives rain at the dam only.",
  "The spillway rating comes from design values and has not been validated.",
  "Forecast correction factors were fitted on the same data they are scored on, so early scores look better than they should.",
] as const;
export const FORECAST_SCHEDULE = "Forecast: GitHub Actions, 14:00, 16:00 and 18:00 IST daily. CWC ingest: Cloudflare cron, every hour at minute 20.";
