"use client";

import { useT } from "@/app/i18n";
import type { VerdictLabel } from "@/lib/band";
import type { Level } from "@/lib/checks";
import type { Key } from "@/lib/i18n";

const VERDICT: Record<VerdictLabel, { cls: string; mark: string; key: Key }> = {
  "In line": { cls: "inline", mark: "●", key: "v.inline" },
  Premium: { cls: "premium", mark: "▲", key: "v.premium" },
  Discount: { cls: "discount", mark: "▼", key: "v.discount" },
  Watching: { cls: "watching", mark: "◔", key: "v.watching" },
  Differ: { cls: "differ", mark: "≠", key: "v.differ" },
  "Not comparable": { cls: "na", mark: "–", key: "v.na" },
};

/** 判定のチップ。色だけに頼らず、言葉と小さな印（● ▲ ▼ –。見積もりで確かめた In line は ✓）を添える */
export function VerdictChip({ label, checked = false, checking = false }: { label: VerdictLabel; checked?: boolean; checking?: boolean }) {
  const { t } = useT();
  // 見積もりで確かめている間は、割高・割安と強く言わない（中立の色と ⋯ の印）
  if (checking) return <span className="chip checking" data-mark="⋯">{t("q.checkingChip")}</span>;
  const v = VERDICT[label];
  return <span className={`chip ${v.cls}`} data-mark={checked && label === "In line" ? "✓" : v.mark}>{t(v.key)}</span>;
}

const LEVEL: Record<Level, { cls: string; mark: string; key: Key }> = {
  OK: { cls: "ok", mark: "✓", key: "lvl.ok" },
  Caution: { cls: "caution", mark: "!", key: "lvl.caution" },
  Warning: { cls: "warning", mark: "✕", key: "lvl.warning" },
};

/** Checks の OK / Caution / Warning のチップ */
export function LevelChip({ level }: { level: Level }) {
  const { t } = useT();
  const v = LEVEL[level];
  return <span className={`chip ${v.cls}`} data-mark={v.mark}>{t(v.key)}</span>;
}
