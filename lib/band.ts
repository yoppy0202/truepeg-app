// 信頼幅 = max(20bps, 取引所間の差) + 時刻のずれの不確かさ。判定は: in band / outside band / not comparable / differ。
// 指示 27: 参照価格（先物）は約 10 分古い。比べる相手も「参照と同じ時刻のプール価格」にする（lib/history.ts）。
// 時刻のずれの不確かさ = 参照の時刻の前後の点のあいだでプール価格が動いた幅。旧「時間の項」（m5・m15・m30 から見積もる）は廃止。
import { MAX_BAND_BPS } from "./params";
import type { Reference } from "./types";

/** 区間ごとの値動きの大きさ（bps・絶対値）。取れない区間は null */
export type Changes = { m5: number | null; m15: number | null; m30: number | null; h1: number | null };

/** 最後の約定がどの区間にあるか。分からなければ null */
export type TradeBucket = "5m" | "15m" | "30m" | "1h" | "over1h" | null;

/** differ = プール価格は範囲外だが、見積もりの中央は範囲内（または逆向きに範囲外）: プールと見積もりが一致しない。どちらにも丸めず両方を出す */
export type Verdict = "in band" | "outside band" | "not comparable" | "differ";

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
  /** 時刻のずれの不確かさ（参照の時刻の前後の点のあいだでプール価格が動いた幅）。不明なら null */
  timeBps: number | null;
  /** not comparable のときの理由 */
  why: string | null;
};

/** 参照と同じ時刻のプール価格での比較（lib/history.ts の compareAtRef）。履歴が足りなければ null */
export type SameTime = {
  /** 同じ時刻の差（bps）= p_ref ÷ 参照 − 1 */
  deviationBps: number;
  /** 時刻のずれの不確かさ（bps）= 参照の時刻の前後の点のあいだでプール価格が動いた幅 */
  spreadBps: number;
};

export type JudgeInput = {
  /** いまのプール価格の差（bps）。価格か参照が無ければ null（「プール価格なし」の判定にだけ使う。判定そのものは sameTime の差） */
  deviationBps: number | null;
  reference: Reference | null;
  /** 同じ時刻の比較。null = 履歴が足りない（Warming up） */
  sameTime: SameTime | null;
  /** 採用プールの残高が $50k 未満 */
  thin: boolean;
  /** チェーン上で確かめた評価額が、表示値の 10% 未満（Empty pool）。Stale price より優先して理由に出す */
  empty?: boolean;
  /** 直近 1 時間の約定が 0 件 */
  old: boolean;
};

export const WHY_WARMING = "warming up";
export const WHY_FAST = "fast market: prices are moving too quickly to compare";

/** 判定（指示 27）: 信頼幅 = 取引所間の差（下限 0.20%）+ 参照の時刻の前後でプール価格が動いた幅。同じ時刻の差が幅の中なら in band */
export function judge(i: JudgeInput): Judgement {
  const ref = i.reference;
  const exchangeBps = ref ? ref.bandBps : null;
  const timeBps = i.sameTime ? i.sameTime.spreadBps : null;
  const none = (why: string): Judgement => ({
    verdict: "not comparable",
    bandBps: exchangeBps !== null && timeBps !== null ? exchangeBps + timeBps : null,
    exchangeBps,
    timeBps,
    why,
  });
  if (!ref) return none("no reference");
  if (i.deviationBps === null) return none("no pool price");
  if (i.empty) return none("empty pool (onchain liquidity is under 10% of the displayed figure)");
  if (i.thin) return none("thin pool (reserves under $50k)");
  if (i.old) return none("few recent trades: the pool price may be out of date");
  if (!i.sameTime) return none(WHY_WARMING); // 今の方式（いまのプール価格と古い参照）に戻さない: 誤判定を出すより出さない
  const bandBps = ref.bandBps + i.sameTime.spreadBps;
  if (bandBps > MAX_BAND_BPS) return none(WHY_FAST);
  return {
    verdict: Math.abs(i.sameTime.deviationBps) <= bandBps ? "in band" : "outside band",
    bandBps,
    exchangeBps: ref.bandBps,
    timeBps: i.sameTime.spreadBps,
    why: null,
  };
}

/** 画面の判定の言葉。Premium / Discount は誤差の範囲（confidence）の外側のときだけ */
export type VerdictLabel = "In line" | "Premium" | "Discount" | "Watching" | "Differ" | "Not comparable";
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
