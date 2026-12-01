import Anthropic from "@anthropic-ai/sdk";
import { askLlm, detectLang, getIndex, hasLlm, takeDailySlot, toSource } from "@/lib/concierge";
import { isLang, type Lang } from "@/lib/i18n";
import type { ChatResponse } from "@/lib/types";

// Identical questions are answered from memory for the instance lifetime.
const answerCache = new Map<string, ChatResponse>();
const CACHE_MAX = 500;

function normalize(q: string) {
  return q.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").replace(/[?？!.。]+$/g, "").trim();
}

export async function POST(req: Request) {
  let message = "";
  let uiLang: Lang = "ko";
  try {
    const body = (await req.json()) as { message?: unknown; lang?: unknown };
    message = typeof body.message === "string" ? body.message.trim() : "";
    if (isLang(body.lang)) uiLang = body.lang;
  } catch {
    /* fall through to validation */
  }
  if (!message || message.length > 500) {
    return Response.json({ ok: false, error: "message must be 1-500 characters" }, { status: 400 });
  }

  const lang = detectLang(message, uiLang);
  const cacheKey = `${lang}|${normalize(message)}`;
  const hit = answerCache.get(cacheKey);
  if (hit) return Response.json({ ...hit, cached: true });

  let res: ChatResponse;
  try {
    const index = await getIndex();
    const hits = index.search(message, 5);

    let answer: string | null = null;
    let notice: ChatResponse["notice"];
    if (!hasLlm()) notice = "no_llm_key";
    else if (!(await takeDailySlot())) notice = "daily_cap";
    else {
      try {
        answer = await askLlm(message, lang, hits.map((h) => h.doc));
        if (!answer) notice = "llm_error";
      } catch (e) {
        // Do not log the request or any key; just the error class/status.
        if (e instanceof Anthropic.APIError) console.error("chat llm error", e.status ?? "", e.name);
        else console.error("chat llm error", e instanceof Error ? e.name : "unknown");
        notice = "llm_error";
      }
    }

    if (answer) {
      res = { ok: true, mode: "llm", lang, answer, sources: hits.map((h) => toSource(h.doc, h.score)) };
    } else {
      const top = hits.slice(0, 3);
      res = {
        ok: true,
        mode: "faq",
        lang,
        answer: null,
        sources: top.map((h, i) => toSource(h.doc, h.score, i === 0)),
        notice: top.length ? notice : "no_match",
      };
    }
  } catch (e) {
    console.error("chat retrieval error", e instanceof Error ? e.name : "unknown");
    return Response.json({ ok: false, mode: "faq", lang, answer: null, sources: [], notice: "llm_error" } satisfies ChatResponse, {
      status: 500,
    });
  }

  // Don't pin transient LLM failures in the cache.
  if (res.notice !== "llm_error" && res.notice !== "daily_cap") {
    if (answerCache.size >= CACHE_MAX) answerCache.delete(answerCache.keys().next().value as string);
    answerCache.set(cacheKey, res);
  }
  return Response.json(res);
}
