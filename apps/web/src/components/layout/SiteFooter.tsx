import { ProvenanceMark } from "@/components/data/ProvenanceMark";
import { CITATION, CWC_DAY_NOTE, DISCLAIMER_TEXT, DISCLAIMER_URL, SITE, STATION_LINE, VALIDATION_LINE } from "@/lib/site";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div>
        <p><strong>{DISCLAIMER_TEXT}</strong> <a href={DISCLAIMER_URL} rel="noopener noreferrer">CWC Flood Forecasting System</a></p>
        <p>An independent academic project. Readings come from {STATION_LINE}. {CWC_DAY_NOTE}</p>
        <p>{VALIDATION_LINE}</p>
      </div>
      <div>
        <p><ProvenanceMark kind="measured" text="Measured by CWC" /></p>
        <p><ProvenanceMark kind="derived" text="Derived by our water balance" /></p>
        <p><ProvenanceMark kind="forecast" text="Forecast by our model" /></p>
      </div>
      <div>
        <p>Cite as: <span className="select-all">{CITATION}</span></p>
        <p><a href={SITE.repoUrl} rel="noopener noreferrer">Source code</a></p>
      </div>
    </footer>
  );
}
