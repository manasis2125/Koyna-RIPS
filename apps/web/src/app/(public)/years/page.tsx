import { AutoRefresh } from "@/components/dashboard/AutoRefresh";
import { YearsView } from "@/components/dashboard/Dashboard";
import { loadSite } from "@/lib/load";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Years", description: "Every monsoon at Koyna Dam on record: inflow, release and level, side by side.", alternates: { canonical: "/years" } };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { year } = await searchParams;
  return <><AutoRefresh /><YearsView {...await loadSite()} year={year} /></>;
}
