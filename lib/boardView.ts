// 一覧の見せ方（表示の規則）。画面のコンポーネントから切り離して、単体テストできるようにする。
import { verdictLabel, type VerdictLabel } from "./band";
import { pct } from "./format";
import type { BoardRow } from "./types";

export const labelOf = (r: BoardRow): VerdictLabel => verdictLabel(r.verdict, r.deviationBps);

/** 上の段（比較できる = In line / Premium / Discount）と、下の段（Not comparable）に分ける。並びは元のまま */
export function splitRows(rows: BoardRow[]): { comparable: BoardRow[]; notComparable: BoardRow[] } {
  const comparable: BoardRow[] = [];
  const notComparable: BoardRow[] = [];
  for (const r of rows) (labelOf(r) === "Not comparable" ? notComparable : comparable).push(r);
  return { comparable, notComparable };
}

export type Summary = { total: number; premium: number; discount: number; inLine: number; notComparable: number };

export function summarize(rows: BoardRow[]): Summary {
  const s: Summary = { total: rows.length, premium: 0, discount: 0, inLine: 0, notComparable: 0 };
  for (const r of rows) {
    const l = labelOf(r);
    if (l === "Premium") s.premium++;
    else if (l === "Discount") s.discount++;
    else if (l === "In line") s.inLine++;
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
