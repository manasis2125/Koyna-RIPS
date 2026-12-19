import { AppShell } from "@/components/layout/AppShell";
import { getFreshnessSnapshot } from "@/components/layout/FreshnessPill";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { UnitProvider } from "@/components/layout/UnitContext";

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  const freshness = getFreshnessSnapshot();
  return (
    <UnitProvider>
      <AppShell freshness={freshness} footer={<SiteFooter />}>
        {children}
      </AppShell>
    </UnitProvider>
  );
}
