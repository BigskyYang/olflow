import type { Lang } from "./i18n";

const TZ = "Asia/Seoul";

export function fmtDate(iso: string, lang: Lang): string {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00+09:00` : iso);
  return new Intl.DateTimeFormat(lang === "ko" ? "ko-KR" : "en-US", {
    timeZone: TZ,
    year: "numeric",
    month: "short",
    day: "numeric",
    weekday: "short",
  }).format(d);
}

export function fmtTime(iso: string, lang: Lang): string {
  return new Intl.DateTimeFormat(lang === "ko" ? "ko-KR" : "en-US", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

export function addMinutesIso(iso: string, min: number): string {
  return new Date(new Date(iso).getTime() + min * 60_000).toISOString();
}

/** YYYY-MM-DD in KST for a Date */
export function kstDateString(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function fmtNumber(n: number, lang: Lang): string {
  return new Intl.NumberFormat(lang === "ko" ? "ko-KR" : "en-US").format(n);
}

/** Is "MM-DD" of `dateIso` within an inclusive [from, to] season (handles wrap-around)? */
export function inSeason(dateIso: string, season: { from: string; to: string } | null): boolean {
  if (!season) return true;
  const md = dateIso.slice(5, 10);
  return season.from <= season.to ? md >= season.from && md <= season.to : md >= season.from || md <= season.to;
}
