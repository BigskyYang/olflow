"use client";

import cfg from "@/data/ops_config.json";
import { MethodDiagram, MetricsView } from "./MetricsView";

import { useT } from "./LangProvider";

type L = { ko: string; en: string };

const P = { ko: "", en: "" };
const FREE = { ko: "공공데이터포털: 이용허락범위 제한 없음", en: "data.go.kr: no usage restriction" };
const SOURCES: { name: L; use: L; license: L }[] = [
  // 한국체육산업개발(주) 8종
  { name: { ko: "입출차정보(전체구역)", en: "Parking entry/exit records (all zones)" }, use: { ko: "출구별 출차 곡선·처리 속도", en: "Per-gate exit curves, flow rate" }, license: P },
  { name: { ko: "차량입출차·공연·날씨 연계 데이터", en: "Parking × performance × weather linked data" }, use: { ko: "공연 관람객 수(관객 규모)", en: "Attendance (audience size)" }, license: FREE },
  { name: { ko: "올림픽공원 공연정보", en: "Olympic Park performances" }, use: { ko: "공연장별 러닝타임 중앙값(KOPIS 회차의 러닝타임 결측 보정)", en: "Median runtime per venue (fills missing KOPIS runtimes)" }, license: P },
  { name: { ko: "영문 공연정보", en: "Performances (English)" }, use: { ko: "영어 안내 공연명", en: "English show titles" }, license: P },
  { name: { ko: "실시간 주차현황", en: "Real-time parking" }, use: { ko: "주차 합계", en: "Parked-car total" }, license: FREE },
  { name: { ko: "자주 묻는 질문정보", en: "FAQ" }, use: { ko: "AI 안내 근거", en: "Concierge grounding" }, license: P },
  { name: { ko: "잔디시설정보", en: "Lawn facilities" }, use: { ko: "기다리는 동안: 개방 기간", en: "While you wait: open season" }, license: P },
  { name: { ko: "올림픽공원 장미정보", en: "Olympic Park rose information" }, use: { ko: "기다리는 동안: 장미 품종명", en: "While you wait: rose variety names" }, license: P },
  // 타기관 3종
  { name: { ko: "KOPIS 공연예술통합전산망", en: "KOPIS performing arts database" }, use: { ko: "공연 회차 일정·좌석 수", en: "Show schedule, seat capacity" }, license: { ko: "출처: (재)예술경영지원센터 공연예술통합전산망(www.kopis.or.kr)", en: "Source: KAMS KOPIS (www.kopis.or.kr)" } },
  { name: { ko: "기상청 단기예보(초단기실황)", en: "KMA short-term forecast (ultra-short-term obs.)" }, use: { ko: "실시간 날씨", en: "Live weather" }, license: { ko: "기상청 (저작자표시)", en: "KMA (attribution)" } },
  { name: { ko: "서울 실시간 도시데이터 (POI127)", en: "Seoul real-time city data (POI127)" }, use: { ko: "공원 인구 혼잡", en: "Park crowd level" }, license: { ko: "서울특별시 열린데이터광장", en: "Seoul Open Data Plaza" } },
  // 위치 참고
  { name: { ko: "OpenStreetMap", en: "OpenStreetMap" }, use: { ko: "출구·공연장·장소 위치 확인", en: "Gate/venue/place positions" }, license: { ko: "© OpenStreetMap 기여자 (ODbL)", en: "© OpenStreetMap contributors (ODbL)" } },
];

const PANEL = cfg.recommended_panel;

const TH = cfg.status_thresholds_min;
const REC = cfg.recommend;
const METHOD: L[] = [
  {
    ko: "추천 근거: 2025년 7월 표본 외 24개 시점에서 예보상 가장 빠른 출구가 실측상 가장 빠른 출구와 24/24 일치했습니다. 다만 모두 남2문으로, 남2문이 구조적으로 여유 있는 출구이기 때문이며 처리 속도는 추정치를 공통으로 썼습니다.",
    en: "Basis: at 24 out-of-sample checkpoints (July 2025) the forecast-fastest gate matched the observed-fastest gate 24/24 — all South Gate 2, a structurally less busy gate; flow rates are shared estimates.",
  },
  {
    ko: `상태 기준: 여유 ≤${TH.light_max}분 · 보통 ≤${TH.moderate_max}분 · 붐빔 그 이상 (실데이터 예보의 최대 대기 분포 P25·P90 근처, 2026-12-01 조정).`,
    en: `Status: light ≤${TH.light_max} min · moderate ≤${TH.moderate_max} min · busy above (set near P25/P90 of forecast max waits, 2026-12-01).`,
  },
  {
    ko: "예보 곡선의 띠는 학습 구간 잔차의 10~90% 범위입니다.",
    en: "The band around the forecast curve is the 10-90% range of training residuals.",
  },
  {
    ko: `출구 추천은 화면별 분배입니다. 각 안내판은 가까운 출구를 기본으로 안내하고, 다른 출구가 최대 대기 ${REC.min_gap_min}분 이상 빠를 때만 바꿔 안내합니다. 차이가 작거나 추천 출구가 붐비면 '30분 뒤 출발'을 안내하고, ${REC.herding_warn_screens}개 이상 화면이 같은 출구를 안내하면 운영자 화면에 쏠림 주의가 뜹니다.`,
    en: `Gate guidance is distributed per screen: each sign shows its nearest gate and switches only when another is at least ${REC.min_gap_min} min faster. If gates are similar or the chosen gate is busy it shows 'leave 30 min later'; when ${REC.herding_warn_screens}+ screens point to one gate, the console warns about herding.`,
  },
  {
    ko: "사이니지 '흐름' 장면의 색은 그 시각에 출발할 때의 최대 대기(남은 공연 차량 × 출구 비율 ÷ 처리 속도, 가장 붐비는 출구 기준)를 상태 기준으로 칠한 것입니다.",
    en: "Colours in the signage 'flow' scene show the max wait if leaving at that time (cars left × gate share ÷ flow rate, worst gate), using the status thresholds.",
  },
  {
    ko: "도보 시간은 직선거리 × 1.3(우회) ÷ 분당 67 m(시속 4 km)로 추정합니다. 출발점은 안내판 위치이며, 사용자가 허락하면 현재 위치를 씁니다(저장·전송하지 않음).",
    en: "Walking time ≈ straight-line distance × 1.3 ÷ 67 m/min (4 km/h), from the sign's position or, with permission, your location (never stored or sent).",
  },
  {
    ko: "지도·약도의 점선 표시는 위치를 OpenStreetMap으로 확인하지 못한 대략 위치입니다.",
    en: "Dashed outlines on maps mark positions not confirmed in OpenStreetMap.",
  },
  {
    ko: "모든 공연의 기준점(t=0)은 예정 종료 시각(시작 시각 + 러닝타임)입니다. 실제 종료 시각과의 차이는 학습 곡선에 이미 반영되어 있어 따로 보정하지 않습니다.",
    en: "t=0 is the scheduled end (start + runtime). Deviation from the actual end is already reflected in the learned curves, so no extra correction is added.",
  },
  {
    ko: "15분 단위 출차 수를 예측합니다. 장소별 평균 정규화 곡선 × 관객 규모(기준선 3)를 기본으로 하고, LightGBM이 이 기준선을 이길 때만 서비스 모델로 씁니다.",
    en: "We forecast cars exiting per 15 min. The default is the venue-normalized curve × audience size (baseline 3); LightGBM is used only if it beats this baseline.",
  },
  {
    ko: "출구별 '아직 출차하지 않은 공연 차량'은 남은 차량 × 해당 출구 이용 비율이고, '최대 약 M분'은 이를 출구의 포화 처리율로 나눈 값입니다. 한 사람 기준 대기의 상한입니다.",
    en: "\"Show cars still to exit\" per gate = remaining cars × gate share; \"up to about M min\" divides that by the gate's saturation flow. It is an upper bound for one driver.",
  },
  {
    ko: "원천이 온전한 2025년 3~7월을 썼고, 시간순으로 3~6월 학습 · 7월 표본 외 검증으로 나눴습니다(8월 이후 원천 잘림). 검증에는 운영과 같게 좌석 기반 추정 관객 수를 넣습니다.",
    en: "Uses Mar-Jul 2025 (complete source data): train Mar-Jun, out-of-sample validation in July (data from August on is truncated). Validation uses the seat-based audience proxy, as in production.",
  },
];

const LIMITS: L[] = [
  { ko: "OLFLOW는 혼잡 분산 안내 도구이며 대피 안내 시스템이 아닙니다. 비상 시에는 현장 매뉴얼과 안내 요원의 지시를 따릅니다.", en: "OLFLOW spreads out departures; it is not an evacuation system. In emergencies, follow on-site procedures and staff." },
  { ko: "연계 데이터의 '방문객' 값(주차대수×3 추정)은 사용하지 않습니다.", en: "The 'visitors' field in the linked data (parked cars × 3 estimate) is not used." },
  { ko: "장소별 혼잡 데이터는 없어 공원 전체 혼잡(서울시)만 표시합니다.", en: "No per-place crowd data; only the whole-park level (Seoul) is shown." },
  { ko: "실시간 데이터는 동2·남2·북2문 주차장 합계 1개 값뿐입니다. 출구별 값은 모두 예보이며, 출구별 실시간 출차 데이터는 없습니다.", en: "The only real-time count is one total for the East 2 / South 2 / North 2 lots. Per-gate values are forecasts; there is no per-gate real-time exit data." },
  { ko: "대기열 도착 시각은 관측되지 않아 '대기 N분'을 단정하지 않습니다.", en: "Queue arrival times are not observed, so we never state an exact wait." },
  { ko: "실제 공연 종료 시각 데이터가 없어 예정 종료 기준으로 예측합니다.", en: "Actual show end times are unavailable; forecasts are anchored to the scheduled end." },
  { ko: "예정 공연의 관객 수는 좌석 수 기반 추정치입니다.", en: "Audience size for future shows is estimated from seat capacity." },
  { ko: "지도의 출구·장소 위치는 대략적인 위치입니다.", en: "Gate and spot positions on the map are approximate." },
];

export function AboutView({ metrics }: { metrics: unknown | null }) {
  const { t, lang } = useT();
  const l = (x: L) => x[lang];
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t("about.title")}</h1>

      <section aria-labelledby="src" className="rounded-lg border border-line bg-white p-4">
        <h2 id="src" className="mb-3 text-lg font-bold">
          {t("about.sources")}
        </h2>
        <ul className="divide-y divide-line">
          {SOURCES.map((s) => (
            <li key={s.name.ko} className="py-2 text-sm">
              <p className="font-semibold">{l(s.name)}</p>
              <p className="text-ink-2">{l(s.use)}</p>
              {l(s.license) && <p className="text-xs text-ink-2">{l(s.license)}</p>}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-ink-2">{lang === "ko" ? "그 밖의 이용 조건: 각 제공처 표기 준수" : "Other terms: as stated by each provider"}</p>
      </section>

      <section aria-labelledby="method" className="rounded-lg border border-line bg-white p-4">
        <h2 id="method" className="mb-3 text-lg font-bold">
          {t("about.method")}
        </h2>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-ink-2">
          {METHOD.map((m) => (
            <li key={m.ko}>{l(m)}</li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="flow" className="rounded-lg border border-line bg-white p-4">
        <h2 id="flow" className="mb-3 text-lg font-bold">
          {lang === "ko" ? "산출 방법 흐름" : "How the forecast is made"}
        </h2>
        <MethodDiagram />
      </section>

      <section aria-labelledby="metrics" className="rounded-lg border border-line bg-white p-4">
        <h2 id="metrics" className="mb-3 text-lg font-bold">
          {t("about.metrics")} · {t("about.nudge")}
        </h2>
        <MetricsView metrics={metrics} />
      </section>

      <section aria-labelledby="panel" className="rounded-lg border border-line bg-white p-4">
        <h2 id="panel" className="mb-2 text-lg font-bold">
          {lang === "ko" ? "현장 사이니지 권장 규격" : "Recommended signage panel"}
        </h2>
        <p className="text-sm text-ink-2">
          {lang === "ko"
            ? `${PANEL.min_inch}″ 이상(가능하면 ${PANEL.preferred_inch}″), 약 ${PANEL.viewing_distance_m} m 거리에서 읽히도록 출구명·대기 시간은 96px(가로 1920×1080 기준), 영문은 국문의 60% 이상으로 표시합니다. 가로(1920×1080)와 세로(1080×1920, ?layout=portrait)를 지원합니다.`
            : `${PANEL.min_inch}″ or larger (${PANEL.preferred_inch}″ preferred). Gate names and minutes 96px (at 1920×1080), English ≥60% of Korean, for reading at about ${PANEL.viewing_distance_m} m. Landscape and portrait (?layout=portrait) supported.`}
        </p>
      </section>

      <section aria-labelledby="limits" className="rounded-lg border border-line bg-white p-4">
        <h2 id="limits" className="mb-2 text-lg font-bold">
          {t("about.limits")}
        </h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">
          {LIMITS.map((x) => (
            <li key={x.ko}>{l(x)}</li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="privacy" className="rounded-lg border border-line bg-white p-4">
        <h2 id="privacy" className="mb-2 text-lg font-bold">
          {t("about.privacy")}
        </h2>
        <p className="text-sm text-ink-2">{t("about.privacy.desc")}</p>
      </section>
    </div>
  );
}
