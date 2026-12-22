import { SITE } from "@/lib/site";
import type { MetadataRoute } from "next";

// Public site only: the admin deployment answers 404 here (see lib/site-part.ts) and its pages carry noindex.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/live/"] },
    sitemap: new URL("/sitemap.xml", SITE.url).toString(),
  };
}
