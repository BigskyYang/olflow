import { STATUS_COLOR, STATUS_COLOR_LIGHT, STATUS_WORD, type Status } from "@/lib/olflow";

/** Status mark with a distinct shape per status: light ●, moderate ▲, busy ■ (never colour alone). */
export function StatusMark({ status, size = 10, surface = "light", ring }: { status: Status; size?: number; surface?: "light" | "dark"; ring?: string }) {
  const color = (surface === "dark" ? STATUS_COLOR : STATUS_COLOR_LIGHT)[status];
  const sw = ring ? Math.max(1.5, size * 0.12) : 0;
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden className="shrink-0">
      {status === "light" && <circle cx={10} cy={10} r={9 - sw / 2} fill={color} stroke={ring} strokeWidth={sw} />}
      {status === "moderate" && <path d="M10 1.5 L19 18 H1 Z" fill={color} stroke={ring} strokeWidth={sw} strokeLinejoin="round" />}
      {status === "busy" && <rect x={2} y={2} width={16} height={16} rx={2} fill={color} stroke={ring} strokeWidth={sw} />}
    </svg>
  );
}

/** Always mark + word. `surface` picks a palette with enough contrast. */
export function StatusDot({
  status,
  lang = "ko",
  word,
  className = "",
  surface = "light",
}: {
  status: Status;
  lang?: "ko" | "en";
  word?: string;
  className?: string;
  surface?: "light" | "dark";
}) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap ${className}`}>
      <StatusMark status={status} size={11} surface={surface} />
      <span>{word ?? STATUS_WORD[status][lang]}</span>
    </span>
  );
}

/** Seoul city-data crowd level: neutral grey with a "공원 인구" label so it is not
 *  confused with the exit forecast status. */
export function CrowdLevel({ level, lang = "ko" }: { level: string; lang?: "ko" | "en" }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm bg-ink-2" />
      <span>{lang === "en" ? (CITY_LEVEL_EN[level] ?? level) : level}</span>
    </span>
  );
}

export const CITY_LEVEL_STATUS: Record<string, Status> = {
  여유: "light",
  보통: "moderate",
  "약간 붐빔": "moderate",
  붐빔: "busy",
};
export const CITY_LEVEL_EN: Record<string, string> = { 여유: "Relaxed", 보통: "Normal", "약간 붐빔": "Slightly busy", 붐빔: "Busy" };
