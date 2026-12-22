/**
 * Schema.org description of the site and its data for search engines (JSON-LD on the home page). It names the three
 * kinds of number and carries the disclaimer, like every other place the data is described.
 */
import { AUTHORS, CWC_CREDIT, DATASET_USAGE, DISCLAIMER_TEXT, DISCLAIMER_URL, SITE, STATION_LINE } from "./site.js";

export function structuredData(): Record<string, unknown>[] {
  const creator = AUTHORS.map((name) => ({ "@type": "Person", name }));
  return [
    { "@context": "https://schema.org", "@type": "WebSite", name: SITE.name, alternateName: SITE.longName, url: SITE.url, description: SITE.description },
    {
      "@context": "https://schema.org",
      "@type": "Dataset",
      name: "Koyna reservoir level, inflow and inflow forecast",
      description:
        `Measured readings of Koyna (Shivsagar) Dam from ${STATION_LINE} (data of the Central Water Commission), inflow derived from ` +
        `a mass-conserving water balance, and a daily model forecast of inflow and level. Every value is labelled measured, derived ` +
        `or forecast. ${DISCLAIMER_TEXT}`,
      url: SITE.url,
      sameAs: SITE.repoUrl,
      creditText: CWC_CREDIT,
      usageInfo: DATASET_USAGE,
      isAccessibleForFree: true,
      creator,
      keywords: ["Koyna Dam", "reservoir inflow", "flood", "forecast", "water balance", "Maharashtra"],
      spatialCoverage: { "@type": "Place", name: "Koyna (Shivsagar) reservoir, Satara district, Maharashtra, India" },
      distribution: [
        { "@type": "DataDownload", encodingFormat: "text/csv", contentUrl: new URL("/data.csv", SITE.url).toString() },
        { "@type": "DataDownload", encodingFormat: "application/json", contentUrl: `${SITE.publicApiUrl}/api/v1/openapi.json` },
      ],
      isBasedOn: DISCLAIMER_URL,
    },
  ];
}
