import { AutoRefresh } from "@/components/dashboard/AutoRefresh";
import { StructuredData } from "@/components/layout/StructuredData";
import { HomeView } from "@/components/dashboard/Dashboard";
import { loadSite } from "@/lib/load";
import { SITE } from "@/lib/site";
import type { Metadata } from "next";

export const metadata: Metadata = { title: { absolute: SITE.title }, alternates: { canonical: "/" } };

export default async function Page() {
  return <><StructuredData /><AutoRefresh /><HomeView {...await loadSite()} /></>;
}
