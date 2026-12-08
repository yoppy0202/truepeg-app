// Pool quote（プールの状態から計算）による判定。画面・サーバーのどちらからも読めるように、重い import を持たない純粋な関数だけ。
//
// 定義（指示 26）: 「割高」は参照価格より高く売れること、「割安」は参照価格より安く買えること。
// Sell と Buy の中央は取引できる値段ではない（手数料 1% のプールは、価格が実勢から ±1% の中のどこにあっても裁定されない）ので、判定に使わない。
//
// 判定の表（プール価格が範囲外の行について。範囲内の行は、この関数に来ない = In line のまま）:
//   Pool quote の Sell（1 株あたりの受取）> 参照 ×（1 + 信頼幅） → premium（Premium（onchain））。% は Sell と参照の差
//   Pool quote の Buy（1 株あたりの支払）< 参照 ×（1 − 信頼幅） → discount（Discount（onchain））。% は Buy と参照の差
//   どちらでもない（参照が Sell と Buy の間か、その近く）        → inline（In line。「Sell −0.35% / Buy +1.74%」と注記）
//   計算できない                                                → 判定しない（呼び出し側が経路の見積もりの表: quote-checked / differ / Not comparable に回す）
// Pool quote が計算できる行では「Pool and quote differ」は使わない。経路の見積もり（Jupiter）は判定に使わず、同じ側が範囲内なら注記だけ
export type OnchainDecision = {
  state: "premium" | "discount" | "inline";
  sellDeviationBps: number;
  buyDeviationBps: number;
  /** 一覧の % の元（premium = Sell の差、discount = Buy の差、inline = 中央の差。inline は画面で Sell / Buy の 2 つを出す） */
  decidingBps: number;
};

export function decideByPoolQuote(bandBps: number, refPrice: number, sellPerShare: number, buyPerShare: number): OnchainDecision | null {
  if (!(refPrice > 0) || !(sellPerShare > 0) || !(buyPerShare > 0)) return null;
  const sell = (sellPerShare / refPrice - 1) * 1e4;
  const buy = (buyPerShare / refPrice - 1) * 1e4;
  if (sell > bandBps) return { state: "premium", sellDeviationBps: sell, buyDeviationBps: buy, decidingBps: sell };
  if (buy < -bandBps) return { state: "discount", sellDeviationBps: sell, buyDeviationBps: buy, decidingBps: buy };
  return { state: "inline", sellDeviationBps: sell, buyDeviationBps: buy, decidingBps: (sell + buy) / 2 };
}

/** Sell と Buy の 2 行（Sell −0.35% / Buy +1.74%）を出す注記か */
export const isSidesNote = (n: string | undefined): n is "between" | "within" => n === "between" || n === "within";

/** In line（inline）の注記（指示 27）。between = 参照が Sell と Buy の間（Sell ≤ 参照 ≤ Buy。プールの手数料の幅）。
 *  間に無い（Sell も Buy も参照の同じ側）ときは、どちらも信頼幅の中なら within（「売値も買値も、信頼幅の中にあります」）。それ以外は注記なし */
export function inlineNote(sellDeviationBps: number, buyDeviationBps: number, bandBps: number): "between" | "within" | undefined {
  if (sellDeviationBps <= 0 && buyDeviationBps >= 0) return "between";
  if (Math.abs(sellDeviationBps) <= bandBps && Math.abs(buyDeviationBps) <= bandBps) return "within";
  return undefined;
}

/** 経路の見積もりの、判定と同じ側（Premium なら Sell、Discount なら Buy）が参照の範囲内か（onchain の行の注記 routed-closer の条件）。取れていなければ false */
export function routedSideInBand(state: "premium" | "discount", bandBps: number, refPrice: number, sell: number | null, buy: number | null): boolean {
  const p = state === "premium" ? sell : buy;
  if (p === null || !(refPrice > 0)) return false;
  return Math.abs((p / refPrice - 1) * 1e4) <= bandBps;
}
