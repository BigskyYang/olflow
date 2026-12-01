import type { Metadata } from "next";
import { DemoView } from "@/components/DemoView";
import cfg from "@/data/ops_config.json";
import { getEventsIndex, getForecast } from "@/lib/data";
import { candidateGates, currentOffset, decide, screenById } from "@/lib/olflow";
import type { Forecast } from "@/lib/types";

export const metadata: Metadata = { title: "시연" };

/** How often screen A's guidance changes along the demo timeline. */
function guidanceChanges(fc: Forecast): number {
  if (!candidateGates(fc).length) return -1;
  const scr = screenById("A");
  let prev = "";
  let n = 0;
  for (let t = cfg.demo.from_min; t <= cfg.demo.to_min; t += cfg.demo.step_min) {
    const off = currentOffset(fc, new Date(new Date(fc.sched_end_ts).getTime() + t * 60_000));
    if (off === null) continue;
    const d = decide(fc, off, "auto", scr?.gate_priority ?? null);
    // same labels as the timeline markers in DemoView
    const k = d.kind === "gate" ? `g${d.gate}${d.isMin}` : d.why === "clear" ? "clear" : "later";
    if (prev && k !== prev) n++;
    prev = k;
  }
  return n;
}

export default async function DemoPage() {
  const all = await getEventsIndex();
  const withFc = await Promise.all(all.map(async (e) => ({ e, fc: await getForecast(e.event_id) })));
  const events = withFc.filter((x) => x.fc).map((x) => x.e);
  // Default: an explicit demo event, else the out-of-sample show where the guidance
  // changes most over time (ties → larger audience).
  let def = events.find((e) => e.demo)?.event_id ?? null;
  if (!def) {
    const tests = withFc.filter((x) => x.e.split === "test" && x.fc) as { e: (typeof all)[number]; fc: Forecast }[];
    tests.sort((a, b) => guidanceChanges(b.fc) - guidanceChanges(a.fc) || b.fc.audience_used - a.fc.audience_used);
    def = tests[0]?.e.event_id ?? events[0]?.event_id ?? null;
  }
  // Keep the picker short: out-of-sample shows first, then the next upcoming ones.
  const list = [...events.filter((e) => e.split === "test"), ...events.filter((e) => e.split === "future").slice(0, 20)];
  return <DemoView events={list} defaultEvent={def} />;
}
