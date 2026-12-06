import type { Metadata } from "next";
import { FigureCaption } from "@/components/data/FigureCaption";
import { ProvenanceChip } from "@/components/data/ProvenanceChip";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { num } from "@/lib/format";

export const metadata: Metadata = {
  title: "Forecast",
  description: "90-hour rainfall, inflow and reservoir level forecast for Koyna. Status and validation.",
};

/** From studies/004 results (data/model/forecast_inflow_hindcast.csv), lead-corrected ECMWF IFS. */
const VALIDATION = [
  { lead: 0, kge: 0.784, nse: 0.806, pbias: 8.6, persistence: 0.818 },
  { lead: 1, kge: 0.762, nse: 0.795, pbias: 10.3, persistence: 0.700 },
  { lead: 2, kge: 0.715, nse: 0.784, pbias: 11.6, persistence: 0.549 },
  { lead: 3, kge: 0.711, nse: 0.765, pbias: 10.6, persistence: 0.382 },
];

export default function ForecastPage() {
  return (
    <div className="shell py-8">
      <p className="text-[11px] tracking-[0.1em] text-ink-3 uppercase">Forecast</p>
      <h1 className="mt-1 max-w-[24ch] text-[2rem] sm:text-[2.4rem]">Rain, inflow and level for the next 90 hours</h1>
      <p className="mt-2 max-w-[62ch] text-[14px] leading-6 text-ink-2">
        A forecast run will show bias-corrected rainfall per basin, the inflow it produces through the calibrated GR4J
        model, and the reservoir level that follows from a release plan.
      </p>

      <Banner variant="info" className="mt-6" title="Forecast pipeline not yet operational">
        No forecast is published on this deployment. The model is calibrated and validated; the scheduled pipeline that
        would issue a run every six hours is not built. Until it is, this page shows validation only — no synthetic
        forecast is drawn.
      </Banner>

      <div className="mt-6 grid gap-4 lg:grid-cols-12">
        <Card
          className="lg:col-span-7"
          title="What the model has demonstrated"
          subtitle="Hindcast, monsoon days 2025–2026 · n = 125"
          actions={<ProvenanceChip kind="derived" />}
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[440px] text-[12.5px]">
              <thead>
                <tr className="border-b border-line text-left text-[11px] tracking-wide text-ink-3 uppercase">
                  <th className="py-2 font-medium">Lead day</th>
                  <th className="py-2 text-right font-medium">KGE</th>
                  <th className="py-2 text-right font-medium">NSE</th>
                  <th className="py-2 text-right font-medium">PBIAS</th>
                  <th className="py-2 text-right font-medium">Persistence KGE</th>
                </tr>
              </thead>
              <tbody>
                {VALIDATION.map((r) => (
                  <tr key={r.lead} className="border-b border-line/60 last:border-0">
                    <td className="py-2">
                      <span className="font-mono">+{r.lead * 24} h</span>
                      <span className="ml-2 text-[11px] text-ink-3">day {r.lead}</span>
                    </td>
                    <td className="tnum py-2 text-right font-mono">{r.kge.toFixed(3)}</td>
                    <td className="tnum py-2 text-right font-mono">{r.nse.toFixed(3)}</td>
                    <td className="tnum py-2 text-right font-mono">{r.pbias > 0 ? "+" : ""}{r.pbias.toFixed(1)}%</td>
                    <td className="tnum py-2 text-right font-mono text-ink-3">{r.persistence.toFixed(3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <FigureCaption>
            <span className="font-medium text-ink-2">Derived</span> · lumped daily GR4J, rain multiplier m = 1.49,
            ECMWF IFS with per-lead bias correction k = 1.65–1.79 · reference is back-calculated inflow · day 0
            persistence is still competitive, so the model is not claimed to beat it at short lead.
          </FigureCaption>
        </Card>

        <Card className="lg:col-span-5" title="What will be published" subtitle="Once the pipeline runs">
          <ol className="space-y-3 text-[13px] leading-5 text-ink-2">
            <li>
              <span className="font-medium text-ink">Rain per basin.</span> 19 model units, 0–90 h, with a P10–P90 band
              from the ensemble. Observed rain is drawn separately, never merged into the same line.
            </li>
            <li>
              <span className="font-medium text-ink">Inflow.</span> Median with an uncertainty band, plus a persistence
              baseline so the reader can see whether the model adds skill.
            </li>
            <li>
              <span className="font-medium text-ink">Level.</span> Level-pool routing of the forecast inflow under a
              stated release plan. The spillway rating is design-based and unvalidated; that caveat travels with the
              number.
            </li>
            <li>
              <span className="font-medium text-ink">Issue metadata.</span> Cycle time, model and pipeline version,
              lead-day bias factors, and a visible &ldquo;not an official warning&rdquo; statement.
            </li>
          </ol>
        </Card>
      </div>

      <div className="mt-4">
        <Banner variant="warn" title="This is not a warning service">
          Forecasts from this project are academic output. For flood warnings and release decisions, follow the Central
          Water Commission and the Government of Maharashtra.
        </Banner>
      </div>

      <p className="mt-4 text-[11.5px] leading-5 text-ink-3">
        Validation source: <span className="font-mono">studies/004-forecast-rain-bias</span> and{" "}
        <span className="font-mono">studies/002-gr4j-calibration</span>. Metrics are {num(125, 0)} monsoon days; a
        negative PBIAS means the model under-predicts volume.
      </p>
    </div>
  );
}
