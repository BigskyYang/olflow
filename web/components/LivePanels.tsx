"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useT } from "./LangProvider";
import { fmtNumber, fmtTime } from "@/lib/format";
import type { DictKey } from "@/lib/i18n";
import { CITY_LEVEL_EN, CITY_LEVEL_STATUS, StatusDot } from "./StatusDot";
import type { LiveCity, LiveParking, LiveWeather } from "@/lib/types";

type State<T> = { status: "loading" } | { status: "done"; data: T };

async function getJson<T>(url: string): Promise<T> {
  try {
    const r = await fetch(url, { cache: "no-store" });
    return (await r.json()) as T;
  } catch {
    return { ok: false, error: "network" } as T;
  }
}


function Card({ title, desc, children }: { title: string; desc: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-line bg-white p-4" aria-live="polite">
      <h3 className="text-sm font-semibold text-ink-2">{title}</h3>
      <p className="mb-2 text-xs text-ink-2">{desc}</p>
      {children}
    </section>
  );
}

function Fail({ msg }: { msg: string }) {
  return <p className="rounded-lg bg-canvas p-3 text-sm text-ink-2">{msg}</p>;
}

export function LivePanels({ compact = false }: { compact?: boolean }) {
  const { t, lang } = useT();
  const [parking, setParking] = useState<State<LiveParking>>({ status: "loading" });
  const [city, setCity] = useState<State<LiveCity>>({ status: "loading" });
  const [weather, setWeather] = useState<State<LiveWeather>>({ status: "loading" });

  const fetchAll = useCallback(() => {
    getJson<LiveParking>("/api/live/parking").then((d) => setParking({ status: "done", data: d }));
    getJson<LiveCity>("/api/live/citydata").then((d) => setCity({ status: "done", data: d }));
    getJson<LiveWeather>("/api/live/weather").then((d) => setWeather({ status: "done", data: d }));
  }, []);

  const load = () => {
    setParking({ status: "loading" });
    setCity({ status: "loading" });
    setWeather({ status: "loading" });
    fetchAll();
  };

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const loading = <p className="text-sm text-ink-2">{t("live.loading")}</p>;
  const stamp = (iso: string, stale?: boolean) => (
    <p className="mt-2 text-xs text-ink-2">
      {stale ? t("live.stale") : t("live.updated")} {fmtTime(iso, lang)}
    </p>
  );
  const level = (l: string) => (lang === "en" ? (CITY_LEVEL_EN[l] ?? l) : l);

  return (
    <div>
      <div className={`grid gap-3 ${compact ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-1"}`}>
        <Card title={t("live.parking")} desc={t("live.parking.desc")}>
          {parking.status === "loading"
            ? loading
            : parking.data.ok
              ? (
                  <>
                    <p className="text-3xl font-bold text-ink tnum">
                      {fmtNumber(parking.data.parking_sum, lang)}
                      <span className="ml-1 text-base font-medium text-ink-2">{t("live.parking.unit")}</span>
                    </p>
                    {stamp(parking.data.fetched_at, parking.data.stale)}
                  </>
                )
              : <Fail msg={t("live.parking.fail")} />}
        </Card>

        <Card title={t("live.city")} desc={t("live.city.desc")}>
          {city.status === "loading"
            ? loading
            : city.data.ok
              ? (
                  <>
                    <p>
                      <StatusDot
                        className="text-2xl font-bold"
                        status={CITY_LEVEL_STATUS[city.data.congestion_level] ?? "moderate"}
                        word={level(city.data.congestion_level)}
                      />
                    </p>
                    {city.data.population_min != null && city.data.population_max != null && (
                      <p className="mt-2 text-sm text-ink-2">
                        {t("live.city.pop", { min: fmtNumber(city.data.population_min, lang), max: fmtNumber(city.data.population_max, lang) })}
                      </p>
                    )}
                    {!compact && lang === "ko" && city.data.congestion_message && (
                      <p className="mt-1 text-sm text-ink-2">{city.data.congestion_message}</p>
                    )}
                    {!compact && city.data.forecast.length > 0 && (
                      <div className="mt-3">
                        <p className="mb-1 text-xs font-semibold text-ink-2">{t("live.city.forecast")}</p>
                        <ul className="flex gap-2 overflow-x-auto pb-1 text-xs">
                          {city.data.forecast.slice(0, 12).map((f) => (
                            <li key={f.time} className="shrink-0 rounded-lg border border-line px-2 py-1 text-center">
                              <div className="text-ink-2">{f.time.slice(11, 16)}</div>
                              <div className="mt-1">
                                <StatusDot status={CITY_LEVEL_STATUS[f.level] ?? "moderate"} word={level(f.level)} />
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {stamp(city.data.fetched_at, city.data.stale)}
                  </>
                )
              : <Fail msg={t("live.city.fail")} />}
        </Card>

        <Card title={t("live.weather")} desc={t("live.weather.desc")}>
          {weather.status === "loading"
            ? loading
            : weather.data.ok
              ? (
                  <>
                    <p className="text-3xl font-bold text-ink tnum">
                      {weather.data.temp_c ?? "–"}
                      <span className="text-base font-medium text-ink-2">°C</span>
                    </p>
                    <p className="text-sm text-ink-2">
                      {weather.data.precip_type != null ? t(`live.pty.${weather.data.precip_type}` as DictKey) : ""}
                    </p>
                    {!compact && (
                      <dl className="mt-2 grid grid-cols-3 gap-2 text-sm">
                        <div>
                          <dt className="text-xs text-ink-2">{t("live.weather.rain")}</dt>
                          <dd>{weather.data.rain_1h_mm ?? "–"} mm</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-ink-2">{t("live.weather.hum")}</dt>
                          <dd>{weather.data.humidity_pct ?? "–"}%</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-ink-2">{t("live.weather.wind")}</dt>
                          <dd>{weather.data.wind_ms ?? "–"} m/s</dd>
                        </div>
                      </dl>
                    )}
                    <p className="mt-2 text-xs text-ink-2">
                      {t("live.weather.base", {
                        date: `${weather.data.base_date.slice(4, 6)}/${weather.data.base_date.slice(6, 8)}`,
                        time: `${weather.data.base_time.slice(0, 2)}:${weather.data.base_time.slice(2)}`,
                      })}
                      {weather.data.stale ? ` · ${t("live.stale")}` : ""}
                    </p>
                  </>
                )
              : <Fail msg={t("live.weather.fail")} />}
        </Card>
      </div>
      <div className="mt-3 flex items-center justify-end gap-3 text-sm">
        {compact && (
          <Link href="/live" className="font-medium text-brand underline-offset-2 hover:underline">
            {t("home.live.more")} →
          </Link>
        )}
        {!compact && (
          <button type="button" onClick={load} className="rounded-lg border border-line bg-white px-3 py-2 font-medium text-ink-2 hover:bg-canvas">
            {t("live.refresh")}
          </button>
        )}
      </div>
    </div>
  );
}
