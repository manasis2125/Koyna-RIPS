import { AppShell } from "@/components/layout/AppShell";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { UnitProvider } from "@/components/layout/UnitContext";
import { getLatest } from "@/lib/api";
import { levelFreshness } from "@/lib/freshness";
import { connection } from "next/server";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  await connection(); // the age of the data is worked out per request, never at build time
  const latest = await getLatest();
  const row = latest.ok ? latest.data : null;
  const freshness = latest.ok
    ? levelFreshness(row && row.level_m !== null ? row.day : null, new Date())
    : { state: "red" as const, label: "Data unavailable" };
  return (
    <UnitProvider>
      <AppShell freshness={freshness} footer={<SiteFooter />}>{children}</AppShell>
    </UnitProvider>
  );
}
