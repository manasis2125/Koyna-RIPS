import { ReservoirView } from "../components/ReservoirView.js";
import { getDaily, getLatest, getStatus } from "../lib/api.js";
import { parseRange, rangeWindow } from "../lib/range.js";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const range = parseRange((await searchParams).range);
  const now = new Date();
  const window = rangeWindow(range, now);
  const [latest, status, daily] = await Promise.all([getLatest(), getStatus(), getDaily(window.from, window.to)]);
  return <ReservoirView latest={latest} status={status} daily={daily} range={range} window={window} now={now} />;
}
