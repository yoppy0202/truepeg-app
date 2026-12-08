// 区間（エピソード）・全体の統計・グラフ用の点（指示 28 第 2 部）。観測の記録（lib/sustain.ts の Obs）から計算するだけで、新しい外部の呼び出しは無い。
import { marketState } from "./fairvalue";
import { SUSTAIN_SEC } from "./params";
import type { Obs } from "./sustain";
import type { MarketState } from "./types";

/** 範囲外が続いた区間。始まり = 同じ向きの範囲外の最初の観測。終わり = 範囲内（または逆向き）に戻った最初の観測の時刻。続いていれば null（ongoing） */
export type Episode = {
  ticker: string;
  /** +1 = Premium 側、−1 = Discount 側 */
  dir: 1 | -1;
  startSec: number;
  endSec: number | null;
  /** 続いた時間（秒）。終わった区間は 終わり − 始まり、続いている区間は 最新の範囲外の観測 − 始まり */
  durationSec: number;
  /** 区間のなかでいちばん離れたときの差（bps、符号つき。Sell_ref か Buy_ref と参照の差。Pool quote が無い回はプール価格の差） */
  maxDevBps: number | null;
  /** 10 分に届いたか（届かなかったものは brief）。観測が 2 回以上で、始まりと最後の範囲外の観測が 10 分以上離れている */
  sustained: boolean;
  ongoing: boolean;
  /** 始まりが記録の先頭（記録より前から続いていた可能性がある。時間は「at least」） */
  beforeRecord: boolean;
  /** 始まりの時点の米国市場の状態 */
  market: MarketState;
};

/** 観測の並び（時刻の昇順）から、銘柄ごとの区間を作る。途中の na（比べられなかった回）は飛ばす。範囲内・逆向きで区間を閉じる */
export function episodesOf(ticker: string, obs: readonly Obs[]): Episode[] {
  const out: Episode[] = [];
  let cur: { dir: 1 | -1; start: number; last: number; n: number; max: number | null; before: boolean } | null = null;
  let seenReal = false;
  const close = (end: number | null) => {
    if (!cur) return;
    const durationSec = (end ?? cur.last) - cur.start;
    out.push({
      ticker,
      dir: cur.dir,
      startSec: cur.start,
      endSec: end,
      durationSec,
      maxDevBps: cur.max,
      sustained: cur.n >= 2 && cur.last - cur.start >= SUSTAIN_SEC,
      ongoing: end === null,
      beforeRecord: cur.before,
      market: marketState(cur.start * 1000),
    });
    cur = null;
  };
  for (const o of obs) {
    if (o.state === "na") continue;
    if (o.state === "in") {
      close(o.t);
    } else {
      if (cur && cur.dir !== o.dir) close(o.t);
      if (!cur) cur = { dir: o.dir as 1 | -1, start: o.t, last: o.t, n: 0, max: null, before: !seenReal };
      cur.last = o.t;
      cur.n++;
      if (o.devBps !== null && (cur.max === null || Math.abs(o.devBps) > Math.abs(cur.max))) cur.max = o.devBps;
    }
    seenReal = true;
  }
  close(null);
  return out;
}

export type MarketCount = { market: MarketState; count: number; medianSec: number | null };
export type EpisodeStats = {
  /** 記録の始まり（最も古い観測。unix 秒）。記録が無ければ null */
  sinceSec: number | null;
  /** 記録の長さ（時間）。24 時間に満たなければ「since TruePeg last restarted」を添える */
  recordHours: number;
  full: boolean;
  /** 10 分以上続いた区間の数と、その銘柄の数 */
  count: number;
  tokens: number;
  /** 10 分に届かなかった一時的な範囲外（brief）の数 */
  brief: number;
  ongoing: { ticker: string; dir: 1 | -1; durationSec: number }[];
  /** 戻るまでの時間（秒、昇順）: 10 分以上続き、終わっていて、記録の先頭より前からではない区間 */
  backSec: number[];
  /** 3 件以上のときだけ中央値・最短・最長を出す */
  medianSec: number | null;
  shortestSec: number | null;
  longestSec: number | null;
  /** 記録の先頭より前から続いていて終わった区間（時間は at least。中央値に入れない） */
  atLeast: number[];
  byMarket: MarketCount[];
  premium: number;
  discount: number;
};

const median = (xs: number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** 全体（または 1 銘柄）の統計。数え方:
 *  1. 10 分に届いた区間だけ数える（届かなかったものは brief として別に数える）
 *  2. 終わっていない区間（ongoing）は「戻るまでの時間」に入れない（入れると短く見える）。別に「ongoing for …」
 *  3. 記録の先頭より前から続いていた区間は、時間に at least を付け、中央値の計算から外す
 *  4. 戻るまでの時間が 3 件未満のときは、中央値を出さず個々の時間を並べる */
export function statsOf(episodes: readonly Episode[], sinceSec: number | null, nowSec: number): EpisodeStats {
  const long = episodes.filter((e) => e.sustained);
  const back = long.filter((e) => !e.ongoing && !e.beforeRecord).map((e) => e.durationSec).sort((a, b) => a - b);
  const markets: MarketState[] = ["regular", "extended", "closed"];
  const recordHours = sinceSec === null ? 0 : Math.max(0, (nowSec - sinceSec) / 3600);
  return {
    sinceSec,
    recordHours,
    full: recordHours >= 24,
    count: long.length,
    tokens: new Set(long.map((e) => e.ticker)).size,
    brief: episodes.filter((e) => !e.sustained).length,
    ongoing: long.filter((e) => e.ongoing).map((e) => ({ ticker: e.ticker, dir: e.dir, durationSec: e.durationSec })),
    backSec: back,
    medianSec: back.length >= 3 ? median(back) : null,
    shortestSec: back.length >= 3 ? back[0] : null,
    longestSec: back.length >= 3 ? back[back.length - 1] : null,
    atLeast: long.filter((e) => !e.ongoing && e.beforeRecord).map((e) => e.durationSec).sort((a, b) => a - b),
    byMarket: markets.map((m) => {
      const es = long.filter((e) => e.market === m);
      const b = es.filter((e) => !e.ongoing && !e.beforeRecord).map((e) => e.durationSec);
      return { market: m, count: es.length, medianSec: b.length >= 3 ? median(b) : null };
    }),
    premium: long.filter((e) => e.dir > 0).length,
    discount: long.filter((e) => e.dir < 0).length,
  };
}

/** 一覧の行のスパークライン用の点（直近 2 時間、最大 max 点に間引く）。[時刻, プール価格の差(bps), 信頼幅(bps)]。比べられなかった回は差・幅が null */
export type SparkPoint = [number, number | null, number | null];
export const SPARK_SEC = 2 * 3600;
export const SPARK_MAX = 24;

/** プール価格（参照の時刻）の参照との差（bps）。参照かプール価格が無ければ null */
export const poolDevBps = (o: Obs): number | null => (o.poolAtRef && o.refPrice ? (o.poolAtRef / o.refPrice - 1) * 1e4 : null);

/** 等間隔に近い形で max 点まで間引く（最初と最後は残す） */
export function thin<T>(xs: readonly T[], max: number): T[] {
  if (xs.length <= max) return [...xs];
  if (max <= 1) return xs.length ? [xs[xs.length - 1]] : [];
  const out: T[] = [];
  for (let i = 0; i < max; i++) out.push(xs[Math.round((i * (xs.length - 1)) / (max - 1))]);
  return out;
}

export function sparkOf(obs: readonly Obs[], nowSec: number): SparkPoint[] {
  const recent = obs.filter((o) => o.t >= nowSec - SPARK_SEC);
  return thin(recent, SPARK_MAX).map((o): SparkPoint => {
    const d = o.state === "na" ? null : poolDevBps(o);
    return [o.t, d === null ? null : Math.round(d), d === null || o.bandBps === null ? null : Math.round(o.bandBps)];
  });
}

/** 詳細ページのグラフの点（記録の全部。最大 600 点）。dev = プール価格の差、sell / buy = Pool quote を参照の時刻に引き戻した Sell_ref・Buy_ref（計算した回だけ） */
export type HistPoint = { t: number; s: "in" | "out" | "na"; dir: 1 | -1 | 0; dev: number | null; band: number | null; sell: number | null; buy: number | null; why: string | null };
export function histPoints(obs: readonly Obs[]): HistPoint[] {
  const r = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);
  return obs.map((o) => ({ t: o.t, s: o.state, dir: o.dir, dev: o.state === "na" ? null : r(poolDevBps(o)), band: r(o.bandBps), sell: r(o.sellBps), buy: r(o.buyBps), why: o.why }));
}

export type TokenHistory = {
  /** 記録の始まり（最も古い観測）。無ければ null */
  sinceSec: number | null;
  points: HistPoint[];
  /** 新しい順 */
  episodes: Episode[];
  stats: EpisodeStats;
};

export function historyOf(ticker: string, obs: readonly Obs[], nowSec: number): TokenHistory {
  const eps = episodesOf(ticker, obs);
  const since = obs.length ? obs[0].t : null;
  return { sinceSec: since, points: histPoints(obs), episodes: [...eps].reverse(), stats: statsOf(eps, since, nowSec) };
}
