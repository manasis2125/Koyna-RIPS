import { DISCLAIMER_TEXT, DISCLAIMER_URL } from "../lib/site.js";

export function Disclaimer() {
  return (
    <p className="border-l-2 border-ink pl-3 text-sm text-ink">
      {DISCLAIMER_TEXT}{" "}
      <a className="text-accent underline underline-offset-2" href={DISCLAIMER_URL} rel="noopener noreferrer">
        CWC Flood Forecasting System
      </a>
    </p>
  );
}
