import { AutoRefresh } from "@/components/dashboard/AutoRefresh";
import { RiversView } from "@/components/dashboard/Dashboard";
import { loadSite } from "@/lib/load";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Rivers", description: "The streams and sub-basins above Koyna Dam in 3D, and the land that floods when streams rise.", alternates: { canonical: "/rivers" } };

export default async function Page() {
  return <><AutoRefresh /><RiversView {...await loadSite()} /></>;
}
