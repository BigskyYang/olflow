"use client";

import Link from "next/link";
import { ExitChart } from "./ExitChart";
import { useT } from "./LangProvider";
import { ParkMap, type MapPoints } from "./ParkMap";
import { addMinutesIso, fmtDate, fmtNumber, fmtTime, inSeason } from "@/lib/format";
import type { DictKey } from "@/lib/i18n";
import { candidateGates, isMock } from "@/lib/olflow";
import type { Forecast, ParkSpot } from "@/lib/types";

function Section({ id, title, desc, children }: { id: string; title: string; desc?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-lg border border-line bg-white p-4">
      <h2 id={id} className="text-lg font-bold">
        {title}
      </h2>
      {desc && <p className="mb-3 mt-1 text-sm text-ink-2">{desc}</p>}
      {children}
    </section>
  );
}

export function EventDetail({ fc, spots, points }: { fc: Forecast; spots: ParkSpot[]; points: MapPoints }) {
  const { t, lang } = useT();
  const title = lang === "en" && fc.title_en ? fc.title_en : fc.title;
  const date = fc.sched_end_ts.slice(0, 10);
  const offsets = [...new Set(fc.gates.flatMap((g) => g.depart_options.map((o) => o.depart_offset_min)))].sort((a, b) => a - b);

  return (
    <div className="space-y-4">
      <Link href="/" className="inline-block text-sm text-brand hover:underline">
        {t("event.back")}
      </Link>

      <header className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {isMock(fc) && <span className="rounded-full bg-[#FFF4E5] px-3 py-1 text-xs font-semibold text-[#B45309]">{lang === "ko" ? "목업 · 샘플 데이터" : "Mock · sample data"}</span>}
          {fc.out_of_sample && !isMock(fc) && (
            <span className="rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand">{t("event.oos")}</span>
          )}
          {fc.concurrent_warning && (
            <span className="rounded-full bg-[#FFF4E5] px-3 py-1 text-xs font-semibold text-ink">{t("event.concurrent.title")}</span>
          )}
        </div>
        <h1 className="text-2xl font-bold leading-snug">{title}</h1>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm text-ink-2">
          <dt className="text-ink-2">{t("event.venue")}</dt>
          <dd>{t(`venue.${fc.venue_code}` as DictKey)}</dd>
          <dt className="text-ink-2">{t("event.schedEnd")}</dt>
          <dd>
            {fmtDate(date, lang)} {fmtTime(fc.sched_end_ts, lang)}
          </dd>
          <dt className="text-ink-2">{t("event.audience")}</dt>
          <dd>
            {fmtNumber(fc.audience_used, lang)} ({fc.audience_source === "actual" ? t("event.audience.actual") : t("event.audience.proxy")})
          </dd>
        </dl>
      </header>

      {fc.concurrent_warning && (
        <div role="alert" className="rounded-lg border border-[#FF8A00] bg-[#FFF4E5] p-4 text-sm text-ink">
          <p className="font-bold">{t("event.concurrent.title")}</p>
          <p className="mt-1">{t("event.concurrent.desc")}</p>
        </div>
      )}

      <Section id="timeline" title={t("event.timeline")}>
        <ExitChart bins={fc.bins} mock={isMock(fc)} />
      </Section>

      <Section id="depart" title={t("event.depart")}>
        <div className="space-y-4">
          {candidateGates(fc).map(({ gate: g }) => (
            <article key={g.gate} className="rounded-xl border border-line p-3">
              <h3 className="font-semibold">
                {(() => {
                  const p = lang === "en" ? points.gates.find((x) => g.gate.startsWith(x.name)) : undefined;
                  const ko = g.gate.replace(/출구$/, "");
                  return p ? `${p.name_en} (${ko})` : ko;
                })()}
              </h3>
              <p className="mb-2 text-xs text-ink-2">
                {t("event.depart.gateMeta", { share: Math.round(g.share * 100), rate: g.sat_rate_per_min })}
              </p>
              <ul className="space-y-2">
                {offsets.map((off) => {
                  const o = g.depart_options.find((x) => x.depart_offset_min === off);
                  if (!o) return null;
                  const best = off === offsets[offsets.length - 1];
                  return (
                    <li key={off} className={`rounded-lg p-2 text-sm ${best ? "bg-brand-soft" : "bg-canvas"}`}>
                      <div className="flex flex-wrap items-baseline justify-between gap-1">
                        <span className="font-semibold">
                          {off === 0 ? t("event.depart.offset0") : t("event.depart.offsetN", { n: off })}
                        </span>
                        <span className="text-xs text-ink-2">
                          {t("event.depart.at", { time: fmtTime(addMinutesIso(fc.sched_end_ts, off), lang) })}
                        </span>
                      </div>
                      <p className="mt-1 text-ink-2">
                        {t("event.depart.short", { n: fmtNumber(o.remaining_cars, lang), m: o.max_wait_min })}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </article>
          ))}
        </div>
        {fc.observed_clear_min_median != null && (
          <p className="mt-4 rounded-lg border-l-4 border-line bg-canvas p-3 text-sm text-ink-2">
            <span className="font-semibold">{t("event.observed")}</span> · {t("event.observed.short", { n: fc.observed_clear_min_median })}
          </p>
        )}
      </Section>

      <Section id="wait" title={t("event.wait")}>
        <ul className="grid gap-3 sm:grid-cols-2">
          {spots.map((s) => {
            const open = inSeason(date, s.open_season);
            return (
              <li key={s.id} className="rounded-xl border border-line p-3">
                <h3 className="font-semibold">{lang === "en" ? s.name_en : s.name}</h3>
                <p className="mt-1 text-xs text-ink-2">
                  {lang === "en" ? s.open_note_en : s.open_note}
                </p>
                {!open && <p className="mt-1 text-xs font-medium text-ink">{t("event.wait.closed")}</p>}
              </li>
            );
          })}
        </ul>
      </Section>

      <ParkMap points={points} spots={spots} venueCode={fc.venue_code} title={t("event.map")} />

      <p className="text-xs text-ink-2">
        {fc.model.name === "baseline3"
          ? lang === "ko"
            ? "예보 모형: 장소별 평균 곡선 × 관객 규모"
            : "Forecast model: venue curve × audience size"
          : fc.model.name}{" "}
        · {lang === "ko" ? "생성" : "built"} {fc.model.version}
      </p>
    </div>
  );
}
