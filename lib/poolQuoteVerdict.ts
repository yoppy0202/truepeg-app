// Pool quote（プールの状態から計算）による判定。画面・サーバーのどちらからも読めるように、重い import を持たない純粋な関数だけ。
//
// 判定の表（範囲外の行について。プール価格が範囲内の行は、この関数に来ない = In line のまま）:
//   Pool quote の中央が、プール価格の差と同じ側に範囲外 → confirmed（Premium / Discount（onchain））。% は Pool quote の差
//   Pool quote の中央が範囲内                              → inline（In line。注記: 最後の約定は、プールがいま示す値から離れていた）。% は Pool quote の差
//   Pool quote の中央が、逆側に範囲外                      → differ（プールの約定と Pool quote が別の側。どちらにも丸めず Differ。表に無い組み合わせ）
//   計算できない                                           → 判定しない（呼び出し側が指示 22 の表: quote-checked / differ / Not comparable に回す）
// 経路の見積もり（Jupiter）は判定に使わない。範囲内なら注記だけ（A routed quote is closer to the reference (not guaranteed).）
export type OnchainDecision = { state: "confirmed" | "inline" | "differ"; midDeviationBps: number };

export function decideByPoolQuote(poolDevBps: number, bandBps: number, refPrice: number, sellPerShare: number, buyPerShare: number): OnchainDecision | null {
  if (!(refPrice > 0) || !(sellPerShare > 0) || !(buyPerShare > 0)) return null;
  const mid = (sellPerShare + buyPerShare) / 2;
  const dev = (mid / refPrice - 1) * 1e4;
  if (Math.abs(dev) <= bandBps) return { state: "inline", midDeviationBps: dev };
  return { state: Math.sign(dev) === Math.sign(poolDevBps) ? "confirmed" : "differ", midDeviationBps: dev };
}

/** 経路の見積もりの中央が参照の範囲内か（onchain の行の注記 routed-closer の条件）。取れていなければ false */
export function routedInBand(bandBps: number, refPrice: number, sell: number | null, buy: number | null): boolean {
  if (sell === null || buy === null || !(refPrice > 0)) return false;
  return Math.abs(((sell + buy) / 2 / refPrice - 1) * 1e4) <= bandBps;
}
