import { structuredData } from "@/lib/structured-data";

/** JSON-LD is data, not script: the browser never runs it, so the CSP is unaffected. */
export function StructuredData() {
  const json = JSON.stringify(structuredData()).replace(/</g, "\\u003c");
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
