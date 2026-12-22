import { DISCLAIMER_TEXT, OFFLINE_COPY } from "@/lib/site";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: OFFLINE_COPY.title, robots: { index: false, follow: false }, alternates: { canonical: "/offline" } };

/** Served by the service worker when a page cannot load. It shows no figure on purpose. */
export default function OfflinePage() {
  return (
    <section className="offline">
      <h1>{OFFLINE_COPY.title}</h1>
      <p>{OFFLINE_COPY.body}</p>
      <p>{OFFLINE_COPY.next}</p>
      <p><Link href="/">{OFFLINE_COPY.link}</Link></p>
      <p><small>{DISCLAIMER_TEXT}</small></p>
    </section>
  );
}
