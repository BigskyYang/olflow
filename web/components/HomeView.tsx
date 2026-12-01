"use client";

import Image from "next/image";
import Link from "next/link";
import { useT } from "./LangProvider";
import { DEMO_QS } from "@/lib/site";
import { SCREENS } from "@/lib/olflow";
import type { ForecastBin } from "@/lib/types";

// Hub: problem → solution → see it → evidence, one line each.

function HeroCurve({ bins }: { bins: ForecastBin[] }) {
  if (bins.length < 2) return null;
  const W = 1600;
  const H = 520;
  const v = bins.map((b) => b.actual ?? b.pred);
  const max = Math.max(...v, 1);
  const X = (i: number) => (i / (bins.length - 1)) * W;
  const Y = (x: number) => H - 30 - (x / max) * (H - 90);
  // monotone cubic (Fritsch–Carlson) so the curve is smooth without overshoot
  const pts = v.map((x, i) => [X(i), Y(x)] as const);
  const n = pts.length;
  const dx = pts.slice(1).map((p, i) => p[0] - pts[i][0]);
  const sl = pts.slice(1).map((p, i) => (p[1] - pts[i][1]) / dx[i]);
  const m = pts.map((_, i) => (i === 0 ? sl[0] : i === n - 1 ? sl[n - 2] : sl[i - 1] * sl[i] <= 0 ? 0 : (sl[i - 1] + sl[i]) / 2));
  for (let i = 0; i < n - 1; i++) {
    if (sl[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / sl[i];
    const b = m[i + 1] / sl[i];
    const h = Math.hypot(a, b);
    if (h > 3) {
      m[i] = (3 * a * sl[i]) / h;
      m[i + 1] = (3 * b * sl[i]) / h;
    }
  }
  const d = pts
    .map((p, i) => {
      if (i === 0) return `M${p[0]},${p[1]}`;
      const q = pts[i - 1];
      const h = dx[i - 1] / 3;
      return `C${q[0] + h},${q[1] + m[i - 1] * h} ${p[0] - h},${p[1] - m[i] * h} ${p[0]},${p[1]}`;
    })
    .join(" ");
  const i0 = bins.findIndex((b) => b.t_min === 0);
  const i30 = bins.findIndex((b) => b.t_min === 30);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
      {i0 >= 0 && i30 > i0 && <rect x={X(i0)} y={0} width={X(i30) - X(i0)} height={H} fill="#FFD400" opacity={0.08} />}
      <path d={`${d} L${W},${H} L0,${H} Z`} fill="#FFFFFF" opacity={0.06} />
      <path d={d} fill="none" stroke="#FFD400" strokeOpacity={0.4} strokeWidth={5} strokeLinejoin="round" strokeLinecap="round" className="draw-in" pathLength={1} vectorEffect="non-scaling-stroke" />
      {i0 >= 0 && <line x1={X(i0)} x2={X(i0)} y1={40} y2={H} stroke="#FFFFFF" strokeOpacity={0.5} strokeDasharray="6 8" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

function Tile({ href, img, title, className = "", newTab }: { href: string; img: { src: string; w: number; h: number }; title: string; className?: string; newTab?: boolean }) {
  return (
    <Link
      href={href}
      target={newTab ? "_blank" : undefined}
      className={`group flex flex-col overflow-hidden rounded-[24px] bg-[#E2E9F4] ring-1 ring-line ${className}`}
    >
      <span className="block min-h-0 flex-1 overflow-hidden">
        <Image src={img.src} alt="" width={img.w} height={img.h} className="h-full w-full object-cover object-left-top transition-transform duration-500 group-hover:scale-[1.02]" />
      </span>
      <span className="flex shrink-0 items-center border-t border-line bg-white px-4 py-3 text-sm font-bold text-ink">{title} →</span>
    </Link>
  );
}

export function HomeView({ bins, binsMock, dataLine, claim, mobileHref }: { bins: ForecastBin[]; binsMock: boolean; dataLine: string | null; claim: string | null; mobileHref: string }) {
  const { t, lang } = useT();
  const screenA = SCREENS[0]?.id ?? "A";
  const ko = lang === "ko";
  return (
    <div className="relative left-1/2 -mt-4 w-screen -translate-x-1/2">
      {/* hero: the problem, drawn */}
      <section className="relative overflow-hidden bg-gradient-to-br from-[#0F1B2D] via-[#16285A] to-[#2A2466] text-white">
        <HeroCurve bins={bins} />
        {binsMock && <span className="absolute bottom-3 right-4 rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-white/80">샘플 곡선</span>}
        <div className="relative mx-auto flex min-h-[460px] max-w-6xl flex-col justify-end px-6 pb-12 pt-20">
          {claim && <p className="w-fit rounded-full bg-[#0F1B2D]/70 px-3 py-1 text-sm font-semibold text-sign-hi backdrop-blur-sm">{claim}</p>}
          <h1 className="mt-3 w-fit max-w-3xl rounded-2xl bg-[#0F1B2D]/45 px-3 py-1 text-[40px] font-bold leading-tight backdrop-blur-sm md:text-[52px]">
            {ko ? "언제, 어느 출구로 나가면 덜 붐비는지 알려 줍니다" : "When and through which gate to leave, with less waiting"}
          </h1>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link href="/demo" className="inline-flex min-h-12 items-center rounded-full bg-sign-hi px-7 text-base font-bold text-sign">
              {ko ? "시연 보기" : "Watch the demo"} →
            </Link>
            <Link href="/about" className="inline-flex min-h-12 items-center rounded-full px-5 text-sm font-semibold text-white ring-1 ring-white/40">
              {t("nav.about")}
            </Link>
          </div>
        </div>
      </section>

      {/* bento */}
      <section className="mx-auto grid max-w-6xl grid-cols-1 gap-4 px-6 py-10 sm:grid-cols-4 sm:grid-rows-[220px_220px]">
        <Tile href={`/signage?screen=${screenA}&${DEMO_QS}`} img={{ src: "/hub/signage.png", w: 1920, h: 1080 }} title={t("hub.signage")} className="h-56 sm:col-span-2 sm:row-span-2 sm:h-auto" newTab />
        <Tile href={`/admin?${DEMO_QS}`} img={{ src: "/hub/admin.png", w: 1440, h: 900 }} title={ko ? "운영자 콘솔" : "Ops console"} className="h-48 sm:col-span-1 sm:h-auto" newTab />
        <Tile href={mobileHref} img={{ src: "/hub/mobile.png", w: 375, h: 812 }} title={t("hub.mobile")} className="h-72 sm:row-span-2 sm:h-auto" />
        <Link href="/about" className="flex flex-col justify-between rounded-[24px] bg-brand p-5 text-white">
          <span className="text-[13px] font-semibold text-white/80">{ko ? "근거" : "Evidence"}</span>
          <span className="text-lg font-bold leading-snug">{dataLine ?? t("hub.data.pending")}</span>
          <span className="text-sm font-semibold">{ko ? "데이터·방법 →" : "Data & method →"}</span>
        </Link>
      </section>
    </div>
  );
}
