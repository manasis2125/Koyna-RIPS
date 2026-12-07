import type { Metadata } from "next";
import type { ReactNode } from "react";
import { DISCLAIMER_TEXT, SITE_TITLE } from "../lib/site.js";
import "./globals.css";

export const metadata: Metadata = {
  title: SITE_TITLE,
  description: `Live Koyna reservoir level, storage, inflow and outflow from CWC FFS, with derived inflow labelled. ${DISCLAIMER_TEXT}`,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
