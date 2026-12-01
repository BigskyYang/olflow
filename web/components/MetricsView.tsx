"use client";

// Reader for public/data/metrics.json (schema owned by analysis/exit_model.py).
// Known keys are shown with fixed labels (whitelist).

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

const MODEL_LABEL: Record<string, string> = {
  base1: "기준선 1 (배경+평균 공연 곡선)",
  base2: "기준선 2 (행사 변수 제외)",
  base3: "기준선 3 (장소 곡선×관객 규모)",
  baseline3: "기준선 3 (장소 곡선×관객 규모)",
  lgbm: "LightGBM",
  lgbm_noevent: "LightGBM (행사 변수 제외)",
};
const METRIC_LABEL: Record<string, string> = {
  peak_mape: "피크 15분 출차 MAPE (%)",
  clear_err_min: "출차 완료 시각 오차 (분)",
  curve_mae: "곡선 MAE (대/15분)",
};
const EXTRA_LABEL: Record<string, string> = {
  lgbm_minus_base3_peak_ape_ci95: "LightGBM − 기준선 3 피크 오차 95% 구간",
};
/** [key, title] in display order; the first present validation key is the primary one. */
const TABLES: [string, string][] = [
  ["out_of_sample", "검증 (표본 외, 2025년 7월)"],
  ["validation", "검증 (표본 외)"],
  ["test_proxy", "검증 (표본 외)"],
  ["test_actual_audience_ref", "참고 · 실측 관객 수 입력"],
  ["train_in_sample_ref", "참고 · 학습 구간 (표본 내)"],
];
const GATE_KO: Record<string, string> = { E2: "동2문", N2: "북2문", S2: "남2문" };

const fmt = (v: unknown): string =>
  typeof v === "number" ? (Number.isInteger(v) ? v.toLocaleString("ko-KR") : v.toFixed(1)) : Array.isArray(v) ? v.map(fmt).join(" ~ ") : String(v ?? "–");

function ModelTable({ title, block, service }: { title: string; block: Obj; service: string | null }) {
  const models = Object.entries(block).filter(([, v]) => isObj(v)) as [string, Obj][];
  const metrics = [...new Set(models.flatMap(([, v]) => Object.keys(v).filter((k) => typeof v[k] === "number")))];
  const extras = Object.entries(block).filter(([, v]) => !isObj(v));
  if (!models.length) return null;
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold text-ink">
        {title}
      </h3>
      <div className="overflow-x-auto">
        <table className="tnum w-full text-left text-sm">
          <thead className="text-xs text-ink-2">
            <tr>
              <th scope="col" className="py-1 pr-3 font-normal">모델</th>
              {metrics.map((k) => (
                <th key={k} scope="col" className="py-1 pr-3 text-right font-normal">
                  {METRIC_LABEL[k] ?? k}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {models.map(([name, vals]) => (
              <tr key={name} className={`border-t border-line ${service === name ? "font-semibold" : ""}`}>
                <th scope="row" className="py-1.5 pr-3 font-normal">
                  {MODEL_LABEL[name] ?? name}
                  {service === name && <span className="ml-1 rounded bg-brand-soft px-1.5 text-[11px] text-brand">서비스</span>}
                </th>
                {metrics.map((k) => (
                  <td key={k} className="py-1.5 pr-3 text-right">
                    {fmt(vals[k])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {extras.map(([k, v]) => (
        <p key={k} className="tnum mt-1 text-xs text-ink-2">
          {EXTRA_LABEL[k] ?? k}: {fmt(v)}
        </p>
      ))}
    </div>
  );
}

export function MetricsView({ metrics }: { metrics: unknown | null }) {
  if (!isObj(metrics)) return <p className="text-sm text-ink-2">검증 결과를 불러오지 못했어요.</p>;
  const m = metrics;
  const service = typeof m.service_model === "string" ? m.service_model : null;

  // validation tables (primary first; drop duplicates of the primary)
  const shown: { key: string; title: string; block: Obj }[] = [];
  let primary = false;
  for (const [key, title] of TABLES) {
    const b = m[key];
    if (!isObj(b)) continue;
    if (title.startsWith("검증")) {
      // (one primary validation table only)
      if (primary) continue;
      primary = true;
    }
    shown.push({ key, title, block: b });
  }

  // nudge
  const ns = isObj(m.nudge_simulation) ? m.nudge_simulation : null;
  const bars = ns
    ? Object.entries(ns)
        .map(([label, v]) => ({ label, value: isObj(v) ? Number(v.peak_15min_reduction_pct) : NaN, n: isObj(v) ? Number(v.n_bundles) : NaN }))
        .filter((b) => Number.isFinite(b.value))
    : [];
  const max = Math.max(...bars.map((b) => b.value), 1);

  // cross-gate exits & source data quality
  const sw = isObj(m.gate_switch_share) ? (m.gate_switch_share as Record<string, number>) : null;
  const log = isObj(m.log) ? m.log : null;
  const blocks = log && isObj(log.month_blocks) ? (log.month_blocks as Record<string, Obj>) : null;
  const truncated = blocks ? Object.entries(blocks).filter(([, v]) => v.truncated_source === true) : [];

  return (
    <div className="space-y-6">
      {shown.map((t) => (
        <ModelTable key={t.key} title={t.title} block={t.block} service={service} />
      ))}

      {bars.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-semibold text-ink">넛지: 관객 일부가 30분 늦게 출발할 때 피크 15분 출차 감소</h3>
          <ul className="space-y-2">
            {bars.map((b) => (
              <li key={b.label} className="grid grid-cols-[4.5rem_1fr_6rem] items-center gap-2 text-sm">
                <span className="text-ink-2">{b.label}</span>
                <span className="h-4 rounded-sm bg-canvas">
                  <span className="block h-4 rounded-sm bg-brand" style={{ width: `${(b.value / max) * 100}%` }} />
                </span>
                <span className="tnum text-right font-semibold">
                  −{fmt(b.value)}%{Number.isFinite(b.n) && <span className="ml-1 text-[11px] font-normal text-ink-2">n={b.n}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {sw && (
        <div>
          <h3 className="mb-1 text-sm font-semibold text-ink">입차 문과 다른 문으로 출차한 비율</h3>
          <table className="tnum text-sm">
            <tbody>
              {Object.entries(sw).map(([g, v]) => (
                <tr key={g} className="border-t border-line">
                  <th scope="row" className="py-1 pr-6 text-left font-normal">
                    {GATE_KO[g] ?? g}
                  </th>
                  <td className="py-1 text-right font-semibold">{Math.round(Number(v) * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {truncated.length > 0 && (
        <div>
          <h3 className="mb-1 text-sm font-semibold text-ink">원천 데이터 품질 발견</h3>
          <table className="tnum text-sm">
            <thead className="text-xs text-ink-2">
              <tr>
                <th className="py-1 pr-6 text-left font-normal">월</th>
                <th className="py-1 pr-6 text-right font-normal">ID 구간(건)</th>
                <th className="py-1 text-left font-normal">추정</th>
              </tr>
            </thead>
            <tbody>
              {truncated.map(([mon, v]) => (
                <tr key={mon} className="border-t border-line">
                  <td className="py-1 pr-6">{mon}</td>
                  <td className="py-1 pr-6 text-right">{fmt(v.id_span)}</td>
                  <td className="py-1">행 한도(65,536)로 잘림 → 절대 수치 분석 제외</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const FLOW = [
  { t: "입출차 2025", d: "게이트별 초 단위 입·출차 기록" },
  { t: "정제", d: "공연 관련 차량만 · 무공연일 기준선 차감" },
  { t: "15분 곡선 학습", d: "예정 종료 기준 −60~+180분 · 기준선 3 vs LightGBM" },
  { t: "출구 분배", d: "출구 이용 비율 × 처리 속도 → 남은 차량·최대 대기" },
  { t: "예보 JSON", d: "공연별 파일 · 표본 외 검증" },
  { t: "안내", d: "사이니지 · Ops · 모바일 · AI 안내" },
];

export function MethodDiagram() {
  return (
    <ol className="flex flex-wrap items-stretch gap-2" aria-label="산출 방법 흐름">
      {FLOW.map((f, i) => (
        <li key={f.t} className="flex items-center gap-2">
          <span className="block w-40 rounded-md border border-line bg-canvas px-3 py-2">
            <span className="block text-sm font-bold text-ink">{f.t}</span>
            <span className="mt-0.5 block text-xs leading-snug text-ink-2">{f.d}</span>
          </span>
          {i < FLOW.length - 1 && (
            <span aria-hidden className="text-ink-2">
              →
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}
