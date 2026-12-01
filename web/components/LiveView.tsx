"use client";

import { useT } from "./LangProvider";
import { LivePanels } from "./LivePanels";

export function LiveView() {
  const { t } = useT();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t("live.title")}</h1>
      <LivePanels />
    </div>
  );
}
