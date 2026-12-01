"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useT } from "./LangProvider";
import type { DictKey } from "@/lib/i18n";
import type { ChatResponse } from "@/lib/types";

interface Turn {
  id: number;
  q: string;
  res: ChatResponse | null;
  error?: boolean;
}

export function ChatBox() {
  const { t, lang } = useT();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const nextId = useRef(1);

  async function ask(q: string) {
    const text = q.trim();
    if (!text || busy) return;
    const id = nextId.current++;
    setTurns((prev) => [...prev, { id, q: text, res: null }]);
    setInput("");
    setBusy(true);
    try {
      const r = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, lang }),
      });
      const data = (await r.json()) as ChatResponse;
      setTurns((prev) => prev.map((x) => (x.id === id ? { ...x, res: data, error: !data.ok } : x)));
    } catch {
      setTurns((prev) => prev.map((x) => (x.id === id ? { ...x, error: true } : x)));
    } finally {
      setBusy(false);
    }
  }

  const examples: DictKey[] = ["chat.ex1", "chat.ex2", "chat.ex3", "chat.ex4"];

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-bold">{t("chat.title")}</h1>
        <p className="mt-1 text-sm text-ink-2">{t("chat.desc")}</p>
      </header>

      {turns.length === 0 && (
        <section aria-labelledby="ex">
          <h2 id="ex" className="mb-2 text-sm font-semibold text-ink-2">
            {t("chat.examples")}
          </h2>
          <ul className="flex flex-wrap gap-2">
            {examples.map((k) => (
              <li key={k}>
                <button
                  type="button"
                  onClick={() => ask(t(k))}
                  className="rounded-full border border-brand bg-white px-3 py-2 text-sm text-brand hover:bg-brand-soft"
                >
                  {t(k)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ol className="space-y-4" aria-live="polite">
        {turns.map((turn) => (
          <li key={turn.id} className="space-y-2">
            <div className="ml-auto w-fit max-w-[85%] rounded-lg rounded-br-sm bg-brand px-4 py-2 text-sm text-white">
              <span className="sr-only">{t("chat.you")}: </span>
              {turn.q}
            </div>
            <div className="max-w-[95%] rounded-lg rounded-bl-sm border border-line bg-white px-4 py-3 text-sm">
              <span className="sr-only">{t("chat.bot")}: </span>
              {!turn.res && !turn.error && <p className="text-ink-2">{t("chat.sending")}</p>}
              {turn.error && <p className="text-danger">{t("chat.error")}</p>}
              {turn.res?.ok && (
                <>
                  {turn.res.answer && <p className="whitespace-pre-wrap leading-relaxed text-ink">{turn.res.answer}</p>}
                  {turn.res.mode === "faq" && (
                    <p className="mb-2 text-xs text-ink-2">
                      {turn.res.notice === "no_match"
                        ? t("chat.notice.no_match")
                        : `${turn.res.notice ? `${t(`chat.notice.${turn.res.notice}` as DictKey)} ` : ""}${t("chat.faqOnly")}`}
                    </p>
                  )}
                  {turn.res.sources.length > 0 && (
                    <div className={turn.res.answer ? "mt-3 border-t border-line pt-2" : ""}>
                      {turn.res.answer && <p className="mb-1 text-xs font-semibold text-ink-2">{t("chat.sources")}</p>}
                      <ol className="space-y-2">
                        {turn.res.sources.map((s, i) => (
                          <li key={s.id} className={turn.res?.answer ? "text-xs text-ink-2" : "rounded-lg bg-canvas p-2"}>
                            <p className={turn.res?.answer ? "" : "font-semibold text-ink"}>
                              [{i + 1}]{" "}
                              {s.href ? (
                                <Link href={s.href} className="text-brand underline-offset-2 hover:underline">
                                  {s.title}
                                </Link>
                              ) : (
                                s.title
                              )}
                            </p>
                            {!turn.res?.answer && <p className="mt-1 text-ink-2">{s.snippet}</p>}
                            <p className="mt-0.5 text-[11px] text-ink-2">{s.source}</p>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </>
              )}
            </div>
          </li>
        ))}
      </ol>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
        className="sticky bottom-2 flex gap-2 rounded-lg border border-line bg-white p-2"
      >
        <label htmlFor="chat-input" className="sr-only">
          {t("chat.placeholder")}
        </label>
        <input
          id="chat-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={500}
          placeholder={t("chat.placeholder")}
          className="min-w-0 flex-1 rounded-xl px-3 py-2 text-base outline-none"
          autoComplete="off"
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy ? "…" : t("chat.send")}
        </button>
      </form>
      <p className="text-xs text-ink-2">{t("chat.disclaimer")}</p>
    </div>
  );
}
