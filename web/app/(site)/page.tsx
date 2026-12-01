import { HomeView } from "@/components/HomeView";
import { getEventsIndex, getForecast, getMetrics } from "@/lib/data";
import { DEMO_QS } from "@/lib/site";
import type { ForecastBin } from "@/lib/types";

/** Data-scale line comes only from metrics.json (`data_summary.text`); never hard-coded. */
function dataLineFrom(m: unknown): string | null {
  if (!m || typeof m !== "object") return null;
  const ds = (m as Record<string, unknown>).data_summary;
  if (ds && typeof ds === "object") {
    const text = (ds as Record<string, unknown>).text;
    if (typeof text === "string" && text.trim()) return text.trim().slice(0, 200);
  }
  return null;
}

/** Hero claim only when the analysis provides it (`data_summary.peak_text`). */
function claimFrom(m: unknown): string | null {
  const ds = m && typeof m === "object" ? (m as Record<string, unknown>).data_summary : null;
  const t = ds && typeof ds === "object" ? (ds as Record<string, unknown>).peak_text : null;
  return typeof t === "string" && t.trim() ? t.trim().slice(0, 120) : null;
}

export default async function Home() {
  const [events, metrics] = await Promise.all([getEventsIndex(), getMetrics()]);
  // Problem graph: the out-of-sample show with measured exits and the largest audience.
  let bins: ForecastBin[] = [];
  let mock = true;
  let bestAud = -1;
  for (const e of events.filter((x) => x.split === "test")) {
    const fc = await getForecast(e.event_id);
    if (fc?.bins?.some((b) => typeof b.actual === "number") && fc.audience_used > bestAud) {
      bestAud = fc.audience_used;
      bins = fc.bins;
      mock = fc.mock === true || fc.title.startsWith("[목업]");
    }
  }
  if (!bins.length) {
    const any = events[0] ? await getForecast(events[0].event_id) : null;
    if (any) {
      bins = any.bins;
      mock = any.mock !== false;
    }
  }
  const mobileHref = `/m?screen=A&${DEMO_QS}`; // hub opens a representative show at +15 min
  return <HomeView bins={bins} binsMock={mock} dataLine={dataLineFrom(metrics)} claim={claimFrom(metrics)} mobileHref={mobileHref} />;
}
