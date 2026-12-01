// Character-bigram BM25 over small in-memory corpora (FAQ + events + forecasts).

export interface Doc {
  id: string;
  kind: "faq" | "event" | "forecast";
  title: string;
  text: string; // full passage handed to the LLM
  indexText?: string; // optional text used for retrieval instead of `text`
  source: string;
  href?: string;
}

const K1 = 1.2;
const B = 0.75;

// Small English -> Korean expansion so English questions can hit the Korean FAQ.
const EXPAND: [RegExp, string][] = [
  [/\bparking\b|\bcar park\b|\bcars?\b|\blot\b/i, "주차 주차장"],
  [/\bfee|price|cost|charge|how much\b/i, "요금"],
  [/\btoilet|restroom|bathroom\b/i, "화장실"],
  [/\bsubway|metro|train|station|bus|transit|public transport/i, "대중교통 지하철 역"],
  [/\bdog|pet|puppy\b/i, "반려견 애완동물"],
  [/\bhours?|open|close|time\b/i, "이용시간 개방 시간"],
  [/\blost|forgot|missing\b/i, "분실 소지품"],
  [/\brose/i, "장미 장미광장 만개"],
  [/\bbloom|flower/i, "개화 만개 꽃"],
  [/\bbike|bicycle|cycling/i, "자전거"],
  [/\bdrone/i, "드론"],
  [/\bsmok/i, "금연 흡연"],
  [/\bwheelchair|accessib|disab/i, "휠체어 장애인"],
  [/\blawn|grass|picnic/i, "잔디 잔디마당 피크닉"],
  [/\bwater fountain|drinking water/i, "음수대"],
  [/\bfountain\b/i, "분수"],
  [/\bstore|shop|snack|food|convenience/i, "매점"],
  [/\bwalk|stroll|venue|hall\b/i, "공연장 오는 방법"],
  [/\bexit|leave|leaving|depart|traffic|crowd|wait/i, "출차 출발 퇴장 혼잡 대기"],
  [/\bconcert|show|performance\b/i, "공연"],
];

export function expandQuery(q: string): string {
  const extra = EXPAND.filter(([re]) => re.test(q)).map(([, ko]) => ko);
  return extra.length ? `${q} ${extra.join(" ")}` : q;
}

const EN_STOP = new Set(
  "a an the to of in on at for and or is are was be do does did can could should would will i my me we our you your it its this that what when where how which who after before about with from by as please".split(" "),
);

/**
 * Character bigrams for Hangul/CJK/digit words (the core retrieval unit).
 * Latin words are kept whole (minus stopwords): bigrams like "th"/"er" are
 * noise in English, and English queries mostly reach Korean docs via EXPAND.
 */
export function tokenize(s: string): string[] {
  const words = s.toLowerCase().normalize("NFKC").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const out: string[] = [];
  for (const w of words) {
    if (/^[a-z]+$/.test(w)) {
      if (!EN_STOP.has(w) && w.length > 1) out.push(`w:${w}`);
    } else if (w.length === 1) out.push(w);
    else for (let i = 0; i < w.length - 1; i++) out.push(w.slice(i, i + 2));
  }
  return out;
}

export class BM25Index {
  private docs: Doc[];
  private tfs: Map<string, number>[];
  private lens: number[];
  private df = new Map<string, number>();
  private avgdl: number;

  constructor(docs: Doc[]) {
    this.docs = docs;
    this.tfs = docs.map((d) => {
      const m = new Map<string, number>();
      // title counted twice: titles are short questions and carry intent
      for (const tok of [...tokenize(d.title), ...tokenize(d.title), ...tokenize(d.indexText ?? d.text)]) m.set(tok, (m.get(tok) ?? 0) + 1);
      return m;
    });
    this.lens = this.tfs.map((m) => [...m.values()].reduce((a, b) => a + b, 0));
    for (const m of this.tfs) for (const k of m.keys()) this.df.set(k, (this.df.get(k) ?? 0) + 1);
    this.avgdl = this.lens.reduce((a, b) => a + b, 0) / Math.max(1, this.lens.length);
  }

  search(query: string, k = 5): { doc: Doc; score: number }[] {
    const qtoks = [...new Set(tokenize(expandQuery(query)))];
    const N = this.docs.length;
    const scored = this.docs.map((doc, i) => {
      const tf = this.tfs[i];
      let s = 0;
      for (const q of qtoks) {
        const f = tf.get(q);
        if (!f) continue;
        const n = this.df.get(q) ?? 0;
        const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
        s += (idf * (f * (K1 + 1))) / (f + K1 * (1 - B + (B * this.lens[i]) / this.avgdl));
      }
      return { doc, score: s };
    });
    return scored.filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, k);
  }
}
