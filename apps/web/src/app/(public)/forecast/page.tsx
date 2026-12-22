import { AutoRefresh } from "@/components/dashboard/AutoRefresh";
import { ForecastView } from "@/components/dashboard/Dashboard";
import { loadSite } from "@/lib/load";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Forecast", description: "Four-day forecast of inflow, rain and lake level at Koyna Dam, with its range.", alternates: { canonical: "/forecast" } };

export default async function Page() {
  return <><AutoRefresh /><ForecastView {...await loadSite()} /></>;
}
