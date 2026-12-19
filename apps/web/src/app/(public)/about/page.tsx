import { ProvenanceChip } from "@/components/data/ProvenanceChip";
import { Card } from "@/components/ui/Card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CWC_CODES, LIMITS, VALIDATION } from "@/lib/docs";
import { PROVENANCE, type Provenance } from "@/lib/provenance";
import { CITATION, SITE, STATION_LINE } from "@/lib/site";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "About & Sources", description: "Where the numbers come from, how they are checked, and what they cannot tell you." };

export default function AboutPage() {
  return (
    <div className="space-y-6">
      <div className="max-w-2xl space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">About this project</h1>
        <p className="text-sm leading-6 text-muted-foreground">
          Koyna RIFS is an independent academic project. It shows how much water Koyna Dam holds, what flows in and out,
          and how much monsoon water the reservoir holds back. It is made for the public and for journalists.
        </p>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="What the labels mean">
          <dl className="space-y-4 text-sm">
            {(Object.keys(PROVENANCE) as Provenance[]).map((k) => (
              <div key={k} className="space-y-1">
                <dt><ProvenanceChip kind={k} /></dt>
                <dd className="text-muted-foreground">{PROVENANCE[k].description}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card title="Source" subtitle={STATION_LINE}>
          <Table>
            <TableHeader><TableRow><TableHead>Code</TableHead><TableHead>What it is</TableHead></TableRow></TableHeader>
            <TableBody>
              {CWC_CODES.map((c) => (
                <TableRow key={c.code}>
                  <TableCell className="align-top font-mono text-xs">{c.code}</TableCell>
                  <TableCell>{c.field}<span className="block text-xs text-muted-foreground">{c.note}</span></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
        <Card title="How well it works">
          <dl className="grid gap-5 sm:grid-cols-2">
            {VALIDATION.map((v) => (
              <div key={v.label}>
                <dt className="text-xs font-medium text-muted-foreground">{v.label}</dt>
                <dd className="tnum text-2xl font-semibold">{v.value}</dd>
                <dd className="mt-1 text-sm text-muted-foreground">{v.text}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card title="What it cannot tell you">
          <ul className="space-y-2.5 text-sm text-muted-foreground">
            {LIMITS.map((l) => <li key={l.title}><strong className="font-medium text-foreground">{l.title}</strong> {l.text}</li>)}
          </ul>
        </Card>
      </div>
      <p className="text-sm text-muted-foreground">
        Cite as: {CITATION} Code and study notes are in the{" "}
        <a className="text-primary underline underline-offset-2" href={SITE.repoUrl} rel="noopener noreferrer">project repository</a>.
      </p>
    </div>
  );
}
