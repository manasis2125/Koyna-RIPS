import { SiteFooter } from "@/components/layout/SiteFooter";
import { RegisterServiceWorker } from "@/components/layout/RegisterServiceWorker";
import { SiteHeader } from "@/components/layout/SiteHeader";
import type { Metadata } from "next";
import { connection } from "next/server";

/** Only the public site links the app manifest; the admin deployment answers 404 for it. */
export const metadata: Metadata = { manifest: "/manifest.webmanifest" };

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  await connection(); // the age of the data is worked out per request, never at build time
  return (
    <div className="site">
      <a href="#main" className="skip">Skip to content</a>
      <SiteHeader />
      <main id="main">{children}</main>
      <SiteFooter />
      <RegisterServiceWorker />
    </div>
  );
}
