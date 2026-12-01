"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LangToggle, useT } from "./LangProvider";
import type { DictKey } from "@/lib/i18n";

const NAV: { href: string; key: DictKey }[] = [
  { href: "/", key: "nav.home" },
  { href: "/demo", key: "nav.demo" },
  { href: "/live", key: "nav.live" },
  { href: "/concierge", key: "nav.concierge" },
  { href: "/about", key: "nav.about" },
];

export function SiteHeader() {
  const { t } = useT();
  const path = usePathname();
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-white/95 backdrop-blur">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:rounded focus:bg-white focus:px-3 focus:py-2">
        {t("nav.skip")}
      </a>
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-4 py-2">
        <Link href="/" className="flex items-center gap-2 text-lg font-bold tracking-tight text-brand">
          {t("app.name")}
        </Link>
        <LangToggle />
      </div>
      <nav aria-label="main" className="mx-auto max-w-3xl overflow-x-auto px-2">
        <ul className="flex gap-1 pb-1 text-sm">
          {NAV.map((n) => {
            const active = n.href === "/" ? path === "/" || path.startsWith("/event") : path.startsWith(n.href);
            return (
              <li key={n.href}>
                <Link
                  href={n.href}
                  aria-current={active ? "page" : undefined}
                  className={`block whitespace-nowrap rounded-md px-3 py-2 font-medium ${
                    active ? "bg-brand-soft text-brand" : "text-ink-2 hover:bg-canvas"
                  }`}
                >
                  {t(n.key)}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </header>
  );
}
