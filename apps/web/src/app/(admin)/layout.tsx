import { sitePart } from "@/lib/site-part";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** The proxy already refuses these pages on the public site; this holds if the proxy is ever skipped. */
export default function AdminGroupLayout({ children }: { children: React.ReactNode }) {
  if (sitePart() !== "admin") notFound();
  return <div className="min-h-screen bg-background text-foreground">{children}</div>;
}
