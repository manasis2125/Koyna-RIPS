import { AutoRefresh } from "@/components/dashboard/AutoRefresh";
import { RainView } from "@/components/dashboard/Dashboard";
import { loadSite } from "@/lib/load";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Rain", description: "Rain at Koyna Dam and over its sub-basins: gauge readings, the last monsoon day by day, and the forecast." };

export default async function Page() {
  return <><AutoRefresh /><RainView {...await loadSite()} /></>;
}
