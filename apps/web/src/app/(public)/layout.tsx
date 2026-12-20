import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { connection } from "next/server";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  await connection(); // the age of the data is worked out per request, never at build time
  return (
    <div className="site">
      <a href="#main" className="skip">Skip to content</a>
      <SiteHeader />
      <main id="main">{children}</main>
      <SiteFooter />
    </div>
  );
}
