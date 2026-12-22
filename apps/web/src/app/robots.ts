import { SITE } from "@/lib/site";
import { sitePart } from "@/lib/site-part";
import type { MetadataRoute } from "next";

// Read per request, like the proxy: the admin site must say "stay out" even if its build did not see SITE_PART.
export const dynamic = "force-dynamic";

/**
 * The admin site answers too (lib/site-part.ts), because crawlers read a 404 here as "allow all". Its pages also carry
 * noindex; this keeps crawlers from fetching them at all.
 */
export default function robots(env: Record<string, string | undefined> = process.env): MetadataRoute.Robots {
  if (sitePart(env) === "admin") return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/live/"] },
    sitemap: new URL("/sitemap.xml", SITE.url).toString(),
  };
}
