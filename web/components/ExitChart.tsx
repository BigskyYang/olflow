"use client";

import { Area, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useT } from "./LangProvider";
import type { ForecastBin } from "@/lib/types";

export function ExitChart({ bins, nowT = null, height = "h-64", table = true, mock = false }: { bins: ForecastBin[]; nowT?: number | null; height?: string; table?: boolean; mock?: boolean }) {
  const { t } = useT();
  const hasActual = bins.some((b) => b.actual != null);
  const data = bins.map((b) => ({
    t: b.t_min,
    band: [b.lo, b.hi] as [number, number],
    pred: b.pred,
    actual: b.actual ?? null,
  }));
  // snap "now" to the bin it falls in (category axis)
  const nowBin = nowT === null ? null : (bins.filter((b) => b.t_min <= nowT).pop()?.t_min ?? null);
  const tick = (v: number) => (v === 0 ? "0" : v > 0 ? `+${v}` : `${v}`);

  return (
    <div className={height === "h-full" ? "h-full" : undefined}>
      <div className={`${height} w-full`} role="img" aria-label={t("event.timeline")}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 4, left: -16 }}>
            <CartesianGrid stroke="#E3E8EF" vertical={false} />
            <XAxis dataKey="t" tickFormatter={tick} tick={{ fontSize: 11 }} interval={1} />
            <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
            <Tooltip
              labelFormatter={(v) => `${tick(Number(v))}${t("event.chart.min")}`}
              formatter={(value, name) => {
                const label = name === "band" ? t("event.chart.band") : name === "pred" ? t("event.chart.pred") : (mock ? t("event.chart.actualMock") : t("event.chart.actual"));
                const shown = Array.isArray(value) ? `${value[0]}–${value[1]}` : String(value);
                return [shown, label];
              }}
            />
            <Legend
              formatter={(v) => (v === "band" ? t("event.chart.band") : v === "pred" ? t("event.chart.pred") : (mock ? t("event.chart.actualMock") : t("event.chart.actual")))}
              wrapperStyle={{ fontSize: 12 }}
            />
            <ReferenceLine x={0} stroke="#4B5563" strokeDasharray="4 3" label={{ value: t("event.chart.end"), position: "insideBottomRight", fontSize: 11, fill: "#4B5563" }} />
            {nowBin !== null && nowBin !== 0 && (
              <ReferenceLine x={nowBin} stroke="#B45309" strokeWidth={2} label={{ value: t("event.chart.now"), position: "insideTopLeft", fontSize: 11, fill: "#B45309" }} />
            )}
            <Area type="monotone" dataKey="band" name="band" stroke="none" fill="#93A9D9" fillOpacity={0.35} isAnimationActive={false} />
            <Line type="monotone" dataKey="pred" name="pred" stroke="#1E3A8A" strokeWidth={2} dot={false} isAnimationActive={false} />
            {hasActual && (
              <Line type="monotone" dataKey="actual" name="actual" stroke="#B45309" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {table && (
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-ink-2">{t("event.chart.table")}</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-right text-xs">
            <caption className="sr-only">{t("event.timeline")}</caption>
            <thead>
              <tr className="text-ink-2">
                <th scope="col" className="p-1 text-left">{t("event.chart.t")}</th>
                <th scope="col" className="p-1">{t("event.chart.pred")}</th>
                <th scope="col" className="p-1">{t("event.chart.band")}</th>
                {hasActual && <th scope="col" className="p-1">{(mock ? t("event.chart.actualMock") : t("event.chart.actual"))}</th>}
              </tr>
            </thead>
            <tbody>
              {bins.map((b) => (
                <tr key={b.t_min} className="border-t border-line">
                  <th scope="row" className="p-1 text-left font-normal">{tick(b.t_min)}</th>
                  <td className="p-1">{b.pred}</td>
                  <td className="p-1">{b.lo}–{b.hi}</td>
                  {hasActual && <td className="p-1">{b.actual ?? "–"}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      )}
    </div>
  );
}
