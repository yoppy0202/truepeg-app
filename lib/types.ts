import type { TradeBucket, Verdict } from "./band";
import type { Sustain } from "./sustain";
import type { Episode, EpisodeStats, SparkPoint } from "./episodes";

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
  /** 取引所間の差の分（bps、片側）= max(10, 市場の min–max)。時間差の分は含まない（lib/band.ts） */
  bandBps: number;
  /** 参照の古さ（秒）= 採用した 5 市場の最終約定からの秒数の中央値 */
  ageSec: number;
  markets: string[];
  /** 参照に使った 5 市場の内訳（最終約定からの秒数つき） */
  components: { market: string; price: number; volume24h: number; ageSec: number }[];
  /** 直近 15 分に約定のある無期限先物の数 */
  nFresh: number;
};

export type MarketState = "regular" | "extended" | "closed";

export type UniverseEntry = {
  ticker: string;
  symbol: string;
  /** CoinGecko の RWA 一覧の名前（会社名など）。無ければ未設定 */
  name?: string;
  /** アイコンの URL（CoinGecko の既存の応答から。許可した配信元だけ）。無ければ未設定（頭文字の丸） */
  iconUrl?: string;
  rwaId: string;
  mint: string;
  poolAddress: string;
  poolName: string;
};

/** 範囲外の行を Jupiter の $1,000 の Sell・Buy の見積もり（1 株あたり、倍率を入れた値）で確かめた結果。pending = 背景で確認中 */
export type QuoteCheck = {
  /** differ = プールは範囲外で、見積もりの Sell も Buy も参照の範囲を越えていない。Pool and quote differ */
  state: "pending" | "differ" | "confirmed" | "unconfirmed";
  sellPerShare: number | null;
  buyPerShare: number | null;
  midPerShare: number | null;
  /** 見積もりの中央と参照価格の差（bps）。取れなければ null */
  midDeviationBps: number | null;
  /** Sell・Buy それぞれと参照価格の差（bps）。取れていれば */
  sellDeviationBps?: number;
  buyDeviationBps?: number;
  /** confirmed のとき、判定を決めた側（Premium = Sell、Discount = Buy）の差（bps）。一覧の % */
  decidingBps?: number;
  /** 確かめてからの経過（秒）。前回の結果を出しているときだけ。pending（前回の結果なし）は無し */
  ageSec?: number;
  /** 見積もりの出どころ（Sell と Buy の合算）。取れていれば */
  source?: QuoteSource;
  /** 引き戻す前の値（指示 27）。sellPerShare 等は参照の時刻に引き戻した値 */
  raw?: { sellPerShare: number | null; buyPerShare: number | null };
};

/** 「いまの価格から ±x% 動かすのに要る額」の片側。usd = 手数料込みの入力（USD）。atLeast = 読んだ範囲では届かなかった（more than）、ends = その方向の流動性が尽きた */
export type DepthSide = { usd: number; atLeast: boolean; ends: boolean };
export type DepthRow = { pct: 1 | 5 | 10; sell: DepthSide; buy: DepthSide };

/** Pool quote（プールの状態から計算した $1,000 の Sell・Buy。Raydium CLMM だけ）。pending = 計算待ち・計算中。unavailable = 計算できない（理由つき。値は作らない） */
export type PoolQuoteView = {
  state: "pending" | "ok" | "unavailable";
  sellPerShare: number | null;
  buyPerShare: number | null;
  midPerShare: number | null;
  /** 中央と参照価格の差（bps）。参照が無い・計算できないとき null */
  midDeviationBps: number | null;
  /** unavailable の理由。unsupported-dex = Raydium CLMM 以外 */
  kind?: "unsupported-dex" | "unsupported-token" | "failed";
  why?: string;
  /** 使った手数料率（分数。0.0025 = 0.25%） */
  feeRate?: number;
  ticksCrossed?: { sell: number; buy: number };
  accountsRead?: number;
  /** 計算してからの経過（秒） */
  ageSec?: number;
  /** 引き戻す前の値（そのとき実際に売れた・買えた値段。ドルの表示用）。sellPerShare・buyPerShare・midPerShare は参照の時刻に引き戻した値（指示 27: × p_ref ÷ p(計算した時刻)）。引き戻していないときは未設定 */
  raw?: { sellPerShare: number; buyPerShare: number; midPerShare: number };
  depth?: DepthRow[];
  /** ±1% 以内の額（Sell 側と Buy 側の小さいほう）。atLeast = 読んだ範囲では届かなかった（more than） */
  within1pct?: { usd: number; atLeast: boolean };
};

/** Jupiter の応答の出どころ: router（metis など）、routePlan の各段の swapInfo.label、RFQ の maker の有無。値は応答のまま */
export type QuoteSource = { routers: string[]; labels: string[]; maker: boolean };

export type BoardRow = {
  ticker: string;
  /** 会社名（CoinGecko の RWA 一覧の名前） */
  name?: string;
  /** アイコンの URL（UniverseEntry と同じ） */
  iconUrl?: string;
  mint: string;
  poolAddress: string;
  poolName: string;
  /** プール価格（生のトークン 1 枚、USD） */
  poolPrice: number | null;
  /** 表示する流動性（USD）。チェーン上で確かめられたらその値、読めなければ CoinGecko の表示値 */
  reserveUsd: number | null;
  /** CoinGecko の表示値（ツールチップ用） */
  cgReserveUsd: number | null;
  /** onchain = チェーン上で確かめた / empty = 表示値の 10% 未満（Empty pool）/ unverified = 読めなかった（表示値のまま） */
  liquidityState: "onchain" | "empty" | "unverified" | "verifying";
  multiplier: Multiplier | null;
  /** 1 株あたり = プール価格 ÷ 有効な倍率 */
  perShare: number | null;
  reference: Reference | null;
  /** 参照が取れないとき null（値を作らない） */
  deviationBps: number | null;
  rawDeviationBps: number | null;
  /** 判定: in band / outside band / not comparable */
  verdict: Verdict;
  /** not comparable の理由 */
  why: string | null;
  /** 誤差幅の合計（取引所間の差 + 時間差）。計算できないとき null */
  bandBps: number | null;
  exchangeBps: number | null;
  /** 時間差の分。不明なら null */
  timeBps: number | null;
  /** 参照の古さ（秒） */
  refAgeSec: number | null;
  /** 採用プールの最後の約定の区間 */
  poolLastTrade: TradeBucket;
  /** 1 株あたりが参照価格と 20% 以上離れている（Unreliable pool price の印） */
  unreliable: boolean;
  /** 予定されている倍率の変更までの残り秒（予定ありのときだけ） */
  secondsToChange: number | null;
  /** プール残高が $10k 未満で価格に使えない */
  thinPool: boolean;
  /** 採用プールの残高が $50k 未満（印。乖離を強調しない） */
  thin: boolean;
  /** 直近 1 時間の約定が 0 件（印。最後の約定の値が古い） */
  old: boolean;
  tradesH1: number | null;
  /** 見積もりでの確認（outside band の行だけ。無ければ未設定） */
  quote?: QuoteCheck | null;
  /** プール価格での差（bps）。確認済み・In line（見積もり）のとき deviationBps は見積もりの中央での差に置き換わるので、元の値をここに残す */
  poolDeviationBps?: number | null;
  /** 同じ回に同じ向きの quote-checked が LAG_MIN_TOKENS 銘柄以上: 参照価格が遅れているだけかもしれない（表示だけ。判定は変えない） */
  refLagging?: boolean;
  /** 参照と同じ時刻（unix 秒 = スナップショットの時刻 − 参照の古さ）と、その時刻のプール価格（1 株あたり）。履歴が足りないとき（Warming up）は null */
  comparedAt?: number | null;
  poolAtRefPerShare?: number | null;
  /** 範囲外が続いているか（指示 28）。範囲外の行だけ付く。watching = 続いた時間が 10 分未満（Premium / Discount とは言わない）、sustained = 10 分以上（Premium / Discount） */
  sustain?: Sustain | null;
  /** 直近 2 時間の小さな線（一覧のスパークライン）の点。最大 24 点 */
  spark?: SparkPoint[];
  /** Pool quote（Raydium CLMM の行だけ）。範囲外の行で計算する */
  poolQuote?: PoolQuoteView | null;
  /** 判定が Pool quote（onchain）で決まった行。チップに「onchain」の印 */
  onchain?: boolean;
  /** onchain の行の注記: routed-closer = 経路の見積もりの同じ側が範囲内（確約ではない）/ between = 参照価格は、このプールの売値と買値の間にある（In line。プールの手数料の幅） */
  onchainNote?: "routed-closer" | "between" | "within";
};

export type Board = {
  asOf: number;
  marketState: MarketState;
  rows: BoardRow[];
  /** 台帳の xStocks のうち一覧に出していないもの（理由つき） */
  notListed: { ticker: string; reason: string }[];
  /** 台帳に載っている xStocks（Solana の Xs mint）の数 */
  ledgerCount: number;
  stale: boolean;
  /** 先物の参照が取れていない（全銘柄が Not comparable。理由は reference temporarily unavailable） */
  refUnavailable: boolean;
  warnings: string[];
  /** 参照価格が遅れているかもしれない注意（無ければ未設定）。ageMin = 該当行の参照の古さの中央値（分） */
  lag?: { ageMin: number };
  /** 同じ時刻で比べた時刻（unix 秒）と、その時刻が何分前か（行の参照の古さの中央値）。比べられた行が無ければ未設定 */
  comparedAt?: { atSec: number; agoMin: number };
  /** 範囲外の区間（直近 24 時間、メモリ内の記録から。新しい順、最大 EPISODES_MAX 件）と、その統計（指示 28 第 2 部）。VPS の 15 分ごとの記録にも入る */
  episodes?: Episode[];
  episodeStats?: EpisodeStats;
  /** 今日（UTC）の CoinGecko 呼び出し回数と上限 */
  cgCalls: { today: number; limit: number };
};
