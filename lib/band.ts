// 誤差幅 = max(10bps, 取引所間の差) + 時間差の分。判定は 3 つ: in band / outside band / not comparable。
// 時間差の分 = 参照の古さを覆う最短の区間（m5・m15・m30）のプールの値動きの大きさ
//            + プール側の古さ（最後の約定が 5 分以内でなければ、その区間の値動き）。追加の呼び出しなし（/pools/multi の値）。
import type { Reference } from "./types";

/** 区間ごとの値動きの大きさ（bps・絶対値）。取れない区間は null */
export type Changes = { m5: number | null; m15: number | null; m30: number | null; h1: number | null };

/** 最後の約定がどの区間にあるか。分からなければ null */
export type TradeBucket = "5m" | "15m" | "30m" | "1h" | "over1h" | null;

/** differ = プール価格は範囲外だが、見積もりの中央は範囲内（または逆向きに範囲外）: プールと見積もりが一致しない。どちらにも丸めず両方を出す */
export type Verdict = "in band" | "outside band" | "not comparable" | "differ";

/** 参照の古さ（秒）を覆う最短の区間の値動き。30 分を超えるとき・値が無いときは null（時間差の分は不明） */
export function refTimeGapBps(refAgeSec: number, ch: Changes): number | null {
  if (refAgeSec <= 300) return ch.m5;
  if (refAgeSec <= 900) return ch.m15;
  if (refAgeSec <= 1800) return ch.m30;
  return null;
}

/** プール側の古さの分。5 分以内なら 0。1 時間を超える・分からないときは null */
export function poolTimeGapBps(bucket: TradeBucket, ch: Changes): number | null {
  switch (bucket) {
    case "5m":
      return 0;
    case "15m":
      return ch.m15;
    case "30m":
      return ch.m30;
    case "1h":
      return ch.h1;
    default:
      return null;
  }
}

/** transactions の m5・m15・m30・h1（買い + 売り）から、最後の約定の区間を出す */
export function lastTradeBucket(tx: { m5: number | null; m15: number | null; m30: number | null; h1: number | null }): TradeBucket {
  if (tx.m5 === null || tx.m15 === null || tx.m30 === null || tx.h1 === null) return null;
  if (tx.m5 > 0) return "5m";
  if (tx.m15 > 0) return "15m";
  if (tx.m30 > 0) return "30m";
  if (tx.h1 > 0) return "1h";
  return "over1h";
}

export type Judgement = {
  verdict: Verdict;
  /** 誤差幅の合計（bps、片側）。計算できないとき null */
  bandBps: number | null;
  /** 取引所間の差の分（max(下限, 市場の min–max)） */
  exchangeBps: number | null;
  /** 時間差の分（参照の古さ + プール側の古さ）。不明なら null */
  timeBps: number | null;
  /** not comparable のときの理由 */
  why: string | null;
};

export type JudgeInput = {
  /** 補正後の乖離（bps）。価格か参照が無ければ null */
  deviationBps: number | null;
  reference: Reference | null;
  changes: Changes | null;
  lastTrade: TradeBucket;
  /** 採用プールの残高が $50k 未満 */
  thin: boolean;
  /** チェーン上で確かめた評価額が、表示値の 10% 未満（Empty pool）。Stale price より優先して理由に出す */
  empty?: boolean;
  /** 直近 1 時間の約定が 0 件 */
  old: boolean;
};

export function judge(i: JudgeInput): Judgement {
  const ref = i.reference;
  const exchangeBps = ref ? ref.bandBps : null;
  const none = (why: string, timeBps: number | null = null): Judgement => ({
    verdict: "not comparable",
    bandBps: exchangeBps !== null && timeBps !== null ? exchangeBps + timeBps : null,
    exchangeBps,
    timeBps,
    why,
  });
  if (!ref) return none("no reference");
  if (i.deviationBps === null) return none("no pool price");
  const refPart = i.changes ? refTimeGapBps(ref.ageSec, i.changes) : null;
  const poolPart = i.changes ? poolTimeGapBps(i.lastTrade, i.changes) : null;
  const timeBps = refPart !== null && poolPart !== null ? refPart + poolPart : null;
  if (i.empty) return none("empty pool (onchain liquidity is under 10% of the displayed figure)", timeBps);
  if (i.thin) return none("thin pool (reserves under $50k)", timeBps);
  if (i.old) return none("few recent trades: the pool price may be out of date", timeBps);
  if (timeBps === null) return none("time gap unknown", null);
  const bandBps = ref.bandBps + timeBps;
  return {
    verdict: Math.abs(i.deviationBps) <= bandBps ? "in band" : "outside band",
    bandBps,
    exchangeBps: ref.bandBps,
    timeBps,
    why: null,
  };
}

/** 画面の判定の言葉。Premium / Discount は誤差の範囲（confidence）の外側のときだけ */
export type VerdictLabel = "In line" | "Premium" | "Discount" | "Differ" | "Not comparable";
export function verdictLabel(v: Verdict, deviationBps: number | null): VerdictLabel {
  if (v === "in band") return "In line";
  if (v === "differ") return "Differ";
  if (v === "outside band" && deviationBps !== null) return deviationBps > 0 ? "Premium" : "Discount";
  return "Not comparable";
}

/** 採用プールの 1 株あたりが参照価格とこれ以上（割合）離れているときは、プール価格が当てにならない印を付ける */
import { UNRELIABLE_GAP } from "./params";
export { UNRELIABLE_GAP };
export function isUnreliable(perShare: number | null, refPrice: number | null): boolean {
  return perShare !== null && refPrice !== null && refPrice > 0 && Math.abs(perShare - refPrice) >= UNRELIABLE_GAP * refPrice;
}
