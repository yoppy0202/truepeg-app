import type { VerdictLabel } from "@/lib/band";
import type { Level } from "@/lib/checks";

const VERDICT = {
  "In line": { cls: "inline", mark: "=" },
  Premium: { cls: "premium", mark: "▲" },
  Discount: { cls: "discount", mark: "▼" },
  "Not comparable": { cls: "na", mark: "–" },
} as const;

/** 判定のチップ。色だけに頼らず、言葉と小さな印（= ▲ ▼ –）を添える */
export function VerdictChip({ label }: { label: VerdictLabel }) {
  const v = VERDICT[label];
  return <span className={`chip ${v.cls}`} data-mark={v.mark}>{label}</span>;
}

const LEVEL = { OK: { cls: "ok", mark: "✓" }, Caution: { cls: "caution", mark: "!" }, Warning: { cls: "warning", mark: "✕" } } as const;

/** Checks の OK / Caution / Warning のチップ */
export function LevelChip({ level }: { level: Level }) {
  const v = LEVEL[level];
  return <span className={`chip ${v.cls}`} data-mark={v.mark}>{level}</span>;
}
