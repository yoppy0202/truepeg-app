export type Multiplier = {
  /** 有効な倍率（有効時刻を過ぎていれば newMultiplier、そうでなければ multiplier） */
  effective: number;
  stored: number;
  next: number | null;
  /** 有効時刻（unix 秒）。無ければ 0 */
  effectiveAt: number;
  /** 予定あり = 有効時刻が未来で、値が現在の倍率と違う */
  pending: boolean;
};

export type Reference = {
  /** 出来高上位 5 市場の中央値 */
  price: number;
  min: number;
  max: number;
  /** 誤差幅（bps、片側）。下限 10 */
  bandBps: number;
  markets: string[];
  /** 直近 15 分に約定のある無期限先物の数 */
  nFresh: number;
};

export type MarketState = "regular" | "extended" | "closed";

export type UniverseEntry = {
  ticker: string;
  symbol: string;
  rwaId: string;
  mint: string;
  poolAddress: string;
  poolName: string;
};

export type BoardRow = {
  ticker: string;
  mint: string;
  poolAddress: string;
  poolName: string;
  /** プール価格（生のトークン 1 枚、USD） */
  poolPrice: number | null;
  reserveUsd: number | null;
  multiplier: Multiplier | null;
  /** 1 株あたり = プール価格 ÷ 有効な倍率 */
  perShare: number | null;
  reference: Reference | null;
  /** 参照が取れないとき null（値を作らない） */
  deviationBps: number | null;
  rawDeviationBps: number | null;
  /** 誤差幅の内側（判定不能） */
  withinBand: boolean | null;
  /** 予定されている倍率の変更までの残り秒（予定ありのときだけ） */
  secondsToChange: number | null;
  /** プール残高が小さく価格に使えない */
  thinPool: boolean;
};

export type Board = {
  asOf: number;
  marketState: MarketState;
  rows: BoardRow[];
  stale: boolean;
  warnings: string[];
  /** 今日（UTC）の CoinGecko 呼び出し回数と上限 */
  cgCalls: { today: number; limit: number };
};
