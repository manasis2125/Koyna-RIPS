import { AutoRefresh } from "@/components/dashboard/AutoRefresh";
import { LakeView } from "@/components/dashboard/Dashboard";
import { loadSite } from "@/lib/load";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "The lake", description: "Shivsagar lake at any level: storage, spread and discharge curves, the dam in 3D, and evaporation.", alternates: { canonical: "/lake" } };

export default async function Page() {
  return <><AutoRefresh /><LakeView {...await loadSite()} /></>;
}
