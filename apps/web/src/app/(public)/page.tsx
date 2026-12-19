import { OverviewView } from "@/components/data/OverviewView";
import { loadHistory } from "@/lib/load";
import { parseWindow } from "@/lib/overview";
import type { Metadata } from "next";

export const metadata: Metadata = { title: { absolute: "Koyna Dam level, storage and flood history · Koyna RIFS" } };

export default async function OverviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const window = parseWindow((await searchParams).window);
  const now = new Date();
  return <OverviewView daily={await loadHistory(now)} window={window} now={now} />;
}
