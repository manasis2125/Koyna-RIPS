import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { API_DESCRIPTION, API_ENDPOINTS } from "@/lib/docs";
import { SITE } from "@/lib/site";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Public API", description: API_DESCRIPTION };

export default function ApiPage() {
  return (
    <div className="space-y-6">
      <div className="max-w-2xl space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Public API</h1>
        <p className="text-sm leading-6 text-muted-foreground">
          The numbers on this site as JSON. No key is needed. Each response says which fields are measured, derived or
          forecast.
        </p>
      </div>
      <Banner variant="info" title="Please cache what you fetch">CWC updates once a day, so a few requests a day are enough.</Banner>
      <Card title="Endpoints" subtitle="All are GET requests">
        <ul className="divide-y">
          {API_ENDPOINTS.map((e) => (
            <li key={e.path} className="space-y-1 py-3 first:pt-0 last:pb-0">
              <a className="font-mono text-xs break-all text-primary underline underline-offset-2" href={`${SITE.publicApiUrl}${e.path}`} rel="noopener noreferrer">
                {SITE.publicApiUrl}{e.path}
              </a>
              <p className="text-sm text-muted-foreground">{e.text}</p>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
