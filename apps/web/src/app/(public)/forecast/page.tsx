import { ForecastView } from "@/components/forecast/ForecastView";
import { getForecast, getLatest } from "@/lib/api";
import { FORECAST_TITLE } from "@/lib/forecast";
import type { Metadata } from "next";

export const metadata: Metadata = { title: FORECAST_TITLE };

export default async function ForecastPage() {
  const [forecast, reservoir] = await Promise.all([getForecast(), getLatest()]);
  return <ForecastView forecast={forecast} reservoir={reservoir} now={new Date()} />;
}
