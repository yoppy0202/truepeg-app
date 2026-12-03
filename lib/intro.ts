// 一覧の先頭の説明に使う実測の 1 例。固定の文言にせず、その時点の値から作る。
import { bps, usd } from "./format";
import type { BoardRow } from "./types";

const PREFERRED = "STRCx";

function complete(r: BoardRow | undefined | null): r is BoardRow & {
  poolPrice: number;
  perShare: number;
  multiplier: NonNullable<BoardRow["multiplier"]>;
  reference: NonNullable<BoardRow["reference"]>;
  deviationBps: number;
  rawDeviationBps: number;
} {
  return !!r && r.poolPrice !== null && r.perShare !== null && !!r.multiplier && !!r.reference && r.deviationBps !== null && r.rawDeviationBps !== null;
}

/** STRCx の補正前・補正後。STRCx が使えないときは、補正の効きが最も大きい銘柄。何も使えなければ null */
export function pickExample(rows: BoardRow[]): BoardRow | null {
  const pref = rows.find((r) => r.ticker === PREFERRED);
  if (complete(pref)) return pref;
  const ok = rows.filter(complete);
  ok.sort((a, b) => Math.abs((b.rawDeviationBps as number) - (b.deviationBps as number)) - Math.abs((a.rawDeviationBps as number) - (a.deviationBps as number)));
  return ok[0] ?? null;
}

export function introExample(rows: BoardRow[]): string | null {
  const r = pickExample(rows);
  if (!complete(r)) return null;
  const band = Math.round(r.reference.bandBps);
  return (
    `Right now, ${r.ticker}: raw pool price ${usd(r.poolPrice)} vs futures ${usd(r.reference.price)} reads as ${bps(r.rawDeviationBps)}. ` +
    `Divided by the on-chain multiplier ${r.multiplier.effective.toFixed(5)} it is ${usd(r.perShare)}, ${bps(r.deviationBps)} ` +
    `(${r.withinBand ? "inside" : "outside"} the ±${band} bps error band).`
  );
}
