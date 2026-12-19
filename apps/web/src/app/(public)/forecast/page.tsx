import type { Metadata } from "next";
import { DataViewFrame } from "@/components/data/DataToolbar";
import { FigureCaption } from "@/components/data/FigureCaption";
import { HindcastSkillChart, RainBiasChart } from "@/components/data/HindcastCharts";
import { ProvenanceChip } from "@/components/data/ProvenanceChip";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { loadForecastDiagnostics } from "@/lib/data/forecast";
import { loadGr4jSim } from "@/lib/data/reservoir";
import { num } from "@/lib/format";
import { DISCLAIMER } from "@/lib/site";

export const metadata: Metadata = {
  title: "90-Hour Forecast",
  description: "90-hour rainfall and inflow forecast verification, weather model bias correction, and skill metrics.",
};

export default function ForecastPage() {
  const diag = loadForecastDiagnostics();
  const gr4j = loadGr4jSim();

  const hindcastRows = (diag?.hindcast ?? []).map((h) => ({
    model: h.model,
    rainMode: h.rain,
    lead: `+${h.leadDay * 24} h`,
    kge: Number(h.kge.toFixed(3)),
    nse: Number(h.nse.toFixed(3)),
    pbiasPct: Number(h.pbiasPct.toFixed(1)),
    nDays: h.n,
  }));

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">90-Hour Inflow Forecast &amp; Skill</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          How accurately the hydrological model predicts water flowing into Koyna Dam up to 3 days ahead using corrected weather forecasts.
        </p>
      </div>

      <Banner variant="warn" title="Live 6-hour forecast feed is connecting">
        Live future forecast runs await backend scheduling. Below is the verified historical performance across 125 monsoon days (2025–2026) — zero synthetic future forecasts are shown. {DISCLAIMER}
      </Banner>

      {!diag ? (
        <EmptyState title="Model verification files not found">
          <p>
            Expected <span className="font-mono">data/model/forecast_inflow_hindcast.csv</span> and{" "}
            <span className="font-mono">forecast_rain_bias.csv</span>.
          </p>
        </EmptyState>
      ) : (
        <>
          <Card
            title="Forecast Accuracy Across Lead Time (0 to +72 Hours)"
            subtitle="Higher KGE means closer match to actual inflow · Compared against persistence baseline"
            actions={<ProvenanceChip kind="derived" />}
          >
            <DataViewFrame
              rows={hindcastRows}
              filename="koyna-90h-inflow-hindcast-skill"
              provenanceNote="Derived forecast verification from data/model/forecast_inflow_hindcast.csv."
              columns={[
                { key: "model", label: "Weather Model" },
                { key: "rainMode", label: "Correction" },
                { key: "lead", label: "Lead Time" },
                { key: "kge", label: "KGE", align: "right" },
                { key: "nse", label: "NSE", align: "right" },
                { key: "pbiasPct", label: "Volume Bias %", align: "right" },
                { key: "nDays", label: "Days", align: "right" },
              ]}
            >
              <div className="grid gap-6 lg:grid-cols-12">
                <div className="lg:col-span-7">
                  <HindcastSkillChart hindcast={diag.hindcast} persistence={diag.persistence} />
                </div>
                <div className="space-y-4 lg:col-span-5">
                  <div className="rounded-lg border bg-card">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Lead</TableHead>
                          <TableHead className="text-right">ECMWF KGE</TableHead>
                          <TableHead className="text-right">NSE</TableHead>
                          <TableHead className="text-right">Baseline</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {diag.hindcast
                          .filter((r) => r.model === "ecmwf_ifs025" && r.rain === "lead-corrected k")
                          .map((r) => {
                            const pers = diag.persistence.find((p) => p.leadDay === r.leadDay)?.kge ?? null;
                            return (
                              <TableRow key={r.leadDay}>
                                <TableCell className="font-mono">+{r.leadDay * 24}h</TableCell>
                                <TableCell className="tnum text-right font-mono font-semibold text-primary">
                                  {r.kge.toFixed(3)}
                                </TableCell>
                                <TableCell className="tnum text-right font-mono">{r.nse.toFixed(3)}</TableCell>
                                <TableCell className="tnum text-right font-mono text-muted-foreground">
                                  {pers ? pers.toFixed(3) : "—"}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                      </TableBody>
                    </Table>
                  </div>

                  {gr4j?.params ? (
                    <div className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
                      <div className="font-semibold text-foreground">
                        Calibrated Runoff Model ({gr4j.params.calibration.join("–")})
                      </div>
                      <div className="mt-1.5 grid grid-cols-2 gap-1 font-mono text-[11px]">
                        <span>Soil capacity x1: {num(gr4j.params.x1, 0)} mm</span>
                        <span>Rain factor m: {num(gr4j.params.rainMultiplier, 2)}×</span>
                        <span>Routing x3: {num(gr4j.params.x3, 0)} mm</span>
                        <span>Lag x4: {num(gr4j.params.x4, 2)} d</span>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </DataViewFrame>
            <FigureCaption>
              At +48h and +72h ahead, bias-corrected ECMWF forecasts stay above 0.71 KGE while simple persistence drops to 0.38.
            </FigureCaption>
          </Card>

          <div className="grid gap-5 lg:grid-cols-12">
            <Card
              className="lg:col-span-7"
              title="Fixing Weather Model Under-Prediction in the Ghats"
              subtitle="Raw NWP rainfall underestimates Western Ghats storms; lead-day multipliers restore water volume"
              actions={<ProvenanceChip kind="derived" />}
            >
              <RainBiasChart rows={diag.rainBias} />
            </Card>

            <Card
              className="lg:col-span-5"
              title="Latest Archived Forecast Runs on Disk"
              subtitle="Most recent NWP cycle files available locally"
              actions={<ProvenanceChip kind="forecast" />}
            >
              {diag.prevRuns.length === 0 ? (
                <p className="text-xs text-muted-foreground">No archived forecast run files found.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="px-2">Model</TableHead>
                      <TableHead className="px-2">Latest</TableHead>
                      <TableHead className="px-2 text-right">d0–d3 Rain (mm)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {diag.prevRuns.map((r) => (
                      <TableRow key={r.file}>
                        <TableCell className="px-2 font-mono text-xs">{r.model}</TableCell>
                        <TableCell className="px-2 font-mono text-xs text-muted-foreground">{r.latestDate}</TableCell>
                        <TableCell className="tnum px-2 text-right font-mono text-xs">
                          {[r.lead0Mm, r.lead1Mm, r.lead2Mm, r.lead3Mm].map((v) => num(v, 1)).join(" / ")}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
