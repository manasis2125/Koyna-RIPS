import { PUBLIC_CHAPTERS, SITE } from "@/lib/site";
import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_CHAPTERS.map((p) => ({ url: new URL(p, SITE.url).toString(), changeFrequency: p === "/" ? "hourly" : "daily" }));
}
