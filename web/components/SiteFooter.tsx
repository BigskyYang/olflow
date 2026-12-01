"use client";

import { useT } from "./LangProvider";

/** Sources in one line. */
export function SiteFooter() {
  const { t } = useT();
  return (
    <footer className="border-t border-line bg-white">
      <p className="mx-auto max-w-5xl px-4 py-4 text-[11px] leading-relaxed text-ink-2">
        {[t("footer.kspo"), t("footer.kma"), t("footer.seoul"), t("footer.kopis"), t("footer.osm")].join(" · ")}
      </p>
    </footer>
  );
}
