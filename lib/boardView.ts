// 一覧の見せ方（表示の規則）。画面のコンポーネントから切り離して、単体テストできるようにする。
import { verdictLabel, type VerdictLabel } from "./band";
import { pct } from "./format";
import type { BoardRow } from "./types";

/** 画面の判定の言葉。範囲外が 10 分続いていない行（sustain.state = watching）は Premium / Discount ではなく Watching */
export const labelOf = (r: BoardRow): VerdictLabel => (r.sustain?.state === "watching" ? "Watching" : verdictLabel(r.verdict, r.deviationBps));

/** 上の段（比較できる = In line / Premium / Discount / Differ）と、下の段（Not comparable）に分ける。並びは元のまま */
export function splitRows(rows: BoardRow[]): { comparable: BoardRow[]; notComparable: BoardRow[] } {
  const comparable: BoardRow[] = [];
  const notComparable: BoardRow[] = [];
  for (const r of rows) (labelOf(r) === "Not comparable" ? notComparable : comparable).push(r);
  return { comparable, notComparable };
}

export type Summary = { total: number; premium: number; discount: number; watching: number; inLine: number; differ: number; notComparable: number };

export function summarize(rows: BoardRow[]): Summary {
  const s: Summary = { total: rows.length, premium: 0, discount: 0, watching: 0, inLine: 0, differ: 0, notComparable: 0 };
  for (const r of rows) {
    const l = labelOf(r);
    if (l === "Watching") s.watching++;
    else if (l === "Premium") s.premium++;
    else if (l === "Discount") s.discount++;
    else if (l === "In line") s.inLine++;
    else if (l === "Differ") s.differ++;
    else s.notComparable++;
  }
  return s;
}

/**
 * 一覧に出す乖離の値。Not comparable の行は % を出さない（桁違いの値を数字として見せない）。
 * 比較できる行は Premium / Discount と Without multiplier を % で出す。
 */
export function gapCells(r: BoardRow): { premium: string; without: string } {
  if (labelOf(r) === "Not comparable") return { premium: "—", without: "—" };
  return { premium: pct(r.deviationBps), without: r.reference ? pct(r.rawDeviationBps) : "—" };
}

/** 見積もりの確認中（Jupiter の $1,000 の見積もりを背景で取っている最中）。確認が終わるまで Premium / Discount とは言わない */
export const isChecking = (r: BoardRow): boolean => r.quote?.state === "pending" && !r.onchain;

/** 参照が遅れているかもしれない行に印を付ける（表示だけ。判定・%・幅は変えない）。
 *  同じ向き（Premium だけ、または Discount だけ）の quote-checked（confirmed）が minTokens 銘柄以上あるとき、その向きの行に refLagging を付ける。
 *  向きが混ざっていても、片方が minTokens 以上ならその向きだけ。戻り値は、印を付けた行の参照の古さの中央値（分）。印が無ければ null */
export function markLagging(rows: BoardRow[], minTokens: number): { ageMin: number } | null {
  // 経路の見積もりで確かめた行（quote-checked）と、Pool quote で確かめた行（onchain）の Premium / Discount を、同じ種類の証拠として数える
  const confirmed = rows.filter((r) => (r.quote?.state === "confirmed" || (r.onchain && r.verdict === "outside band")) && r.reference);
  const up = confirmed.filter((r) => labelOf(r) === "Premium");
  const down = confirmed.filter((r) => labelOf(r) === "Discount");
  const flagged = [...(up.length >= minTokens ? up : []), ...(down.length >= minTokens ? down : [])];
  for (const r of flagged) r.refLagging = true;
  if (flagged.length === 0) return null;
  const ages = flagged.map((r) => (r.refAgeSec ?? 0) / 60).sort((a, b) => a - b);
  const mid = ages.length % 2 ? ages[(ages.length - 1) / 2] : (ages[ages.length / 2 - 1] + ages[ages.length / 2]) / 2;
  return { ageMin: Math.max(1, Math.round(mid)) };
}

/** 前回の確かめからの経過（分、切り捨て）。経過を出さない行（確かめていない・確認中）は null */
export const quoteAgeMin = (r: BoardRow): number | null => (r.quote?.ageSec === undefined ? null : Math.floor(r.quote.ageSec / 60));

export type SummaryChecking = Summary & { checking: number };

/** 要約とピルの件数。確認中の行は Premium / Discount / In line に数えず checking に数える（All の total には含む） */
export function summarizeChecking(rows: BoardRow[]): SummaryChecking {
  const s: SummaryChecking = { total: rows.length, premium: 0, discount: 0, watching: 0, inLine: 0, differ: 0, notComparable: 0, checking: 0 };
  for (const r of rows) {
    if (isChecking(r)) {
      s.checking++;
      continue;
    }
    const l = labelOf(r);
    if (l === "Watching") s.watching++;
    else if (l === "Premium") s.premium++;
    else if (l === "Discount") s.discount++;
    else if (l === "In line") s.inLine++;
    else if (l === "Differ") s.differ++;
    else s.notComparable++;
  }
  return s;
}

/** 流動性の onchain 確認の進み具合。まだ読んでいない行（verifying）が 1 つでもあれば verifying = true（値を「確認中」と出す） */
export function liquidityProgress(rows: BoardRow[]): { verifying: boolean; done: number; total: number; verified: number; empty: number } {
  const done = rows.filter((r) => r.liquidityState !== "verifying").length;
  return {
    verifying: done < rows.length,
    done,
    total: rows.length,
    verified: rows.filter((r) => r.liquidityState === "onchain").length,
    empty: rows.filter((r) => r.liquidityState === "empty").length,
  };
}
