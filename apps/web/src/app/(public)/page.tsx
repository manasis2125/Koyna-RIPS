import { AutoRefresh } from "@/components/dashboard/AutoRefresh";
import { HomeView } from "@/components/dashboard/Dashboard";
import { loadSite } from "@/lib/load";
import { SITE } from "@/lib/site";
import type { Metadata } from "next";

export const metadata: Metadata = { title: { absolute: SITE.title } };

export default async function Page() {
  return <><AutoRefresh /><HomeView {...await loadSite()} /></>;
}
