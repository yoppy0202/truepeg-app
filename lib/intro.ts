// 一覧の先頭の説明。数値はその時点の実測から作る（固定の文言にしない）。
import { pctAbs, pctRange } from "./format";
import type { BoardRow } from "./types";

const PREFERRED = "STRCx";

function complete(r: BoardRow | undefined | null): r is BoardRow & {
  perShare: number;
  multiplier: NonNullable<BoardRow["multiplier"]>;
  reference: NonNullable<BoardRow["reference"]>;
  deviationBps: number;
  rawDeviationBps: number;
} {
  return !!r && r.perShare !== null && !!r.multiplier && !!r.reference && r.deviationBps !== null && r.rawDeviationBps !== null;
}

const BIG_MULTIPLIER = 1.05;

/**
 * 例にする銘柄。倍率が 1.05 以上で判定が In line の銘柄があれば、その中で補正の効きが最も大きいもの。
 * 無ければ STRCx。それも使えないときは、補正の効きが最も大きい銘柄。何も使えなければ null
 */
export function pickExample(rows: BoardRow[]): BoardRow | null {
  const effect = (b: BoardRow) => Math.abs((b.rawDeviationBps as number) - (b.deviationBps as number));
  const inLine = rows.filter((r) => complete(r) && r.verdict === "in band" && r.multiplier!.effective >= BIG_MULTIPLIER);
  inLine.sort((a, b) => effect(b) - effect(a));
  if (inLine[0]) return inLine[0];
  const pref = rows.find((r) => r.ticker === PREFERRED);
  if (complete(pref)) return pref;
  const ok = rows.filter(complete);
  ok.sort((a, b) => Math.abs((b.rawDeviationBps as number) - (b.deviationBps as number)) - Math.abs((a.rawDeviationBps as number) - (a.deviationBps as number)));
  return ok[0] ?? null;
}

export const INTRO_HEADING = "Is this tokenized stock priced right?";
export const INTRO_SECOND = "TruePeg applies the onchain multiplier, compares with futures that trade 24/7, and tells you when a gap is too small to be real.";

/** 例の文の材料（言語ごとの文は画面の辞書で組み立てる）。使える銘柄が無ければ null */
export function introParts(rows: BoardRow[]): { ticker: string; raw: string; above: boolean; gap: string; band: string } | null {
  const r = pickExample(rows);
  if (!complete(r)) return null;
  const raw = Math.abs(r.rawDeviationBps);
  return { ticker: r.ticker, raw: raw >= 1000 ? `${(raw / 100).toFixed(1)}%` : pctAbs(raw), above: r.rawDeviationBps >= 0, gap: pctAbs(r.deviationBps), band: pctRange(r.bandBps) };
}

/** 例: "Tokenized stocks on Solana carry a multiplier for dividends and splits. Ignore it and STRCx looks 11.0% above the stock. Apply it and the gap is 0.03%." */
export function introExample(rows: BoardRow[]): string | null {
  const r = pickExample(rows);
  if (!complete(r)) return null;
  const raw = Math.abs(r.rawDeviationBps);
  // 大きい差は小数 1 桁、小さい差は 2 桁（11.0% / 0.35%）
  const rawText = raw >= 1000 ? `${(raw / 100).toFixed(1)}%` : pctAbs(raw);
  const dir = r.rawDeviationBps >= 0 ? "above" : "below";
  return (
    `Tokenized stocks on Solana carry a multiplier for dividends and splits. Ignore it and ${r.ticker} looks ${rawText} ${dir} the stock. ` +
    `Apply it and the gap is ${pctAbs(r.deviationBps)} (${pctRange(r.bandBps)}).`
  );
}
