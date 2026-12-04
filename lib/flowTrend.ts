// Flow の「新しい株建てプール」の傾向の集計と、36 時間チャートの期間の切り出し。どちらも追加の呼び出しはしない（取れたデータだけで数える）。
import type { NewestPool } from "./flow";

/** 新しいプールの傾向に使う件数の上限（件数で打ち切る。期間では切らない） */
export const NEWEST_MAX = 100;
/** 「流動性が小さい」とみなす境目（USD）。これ未満のプールの割合を出す */
export const TREND_LOW_USD = 1000;
/** 時間ごとのチャートに出す最大の時間数（古い方は切る） */
export const TREND_MAX_HOURS = 48;

export type TrendQuote = { symbol: string; count: number };
export type TrendHour = { t: number; count: number; /** 範囲の端で、その 1 時間の全部は見えていない */ partial: boolean };
export type NewestTrend = {
  /** 傾向の対象にした（取れた）プールの数 */
  count: number;
  /** 取れた中で一番古いものの経過秒（現在 − 作成）。作成日時のあるものが無ければ null */
  spanSec: number | null;
  /** 1 時間あたりの件数（count ÷ 経過時間）。経過が 1 分未満なら null */
  perHour: number | null;
  /** 建値にされた株トークンの上位（件数の多い順）。台帳に無いものと上位に入らないものは other に入る */
  quotes: TrendQuote[];
  other: number;
  /** 時間（UTC の 1 時間ごと）ごとの作成数。古い順 */
  hourly: TrendHour[];
  totalReserve: number;
  totalVol24: number;
  /** 流動性が TREND_LOW_USD 未満のプールの数 */
  lowCount: number;
  lowShare: number | null;
  /** 件数の上限に当たっている（取れた範囲の先にもプールがありうる） */
  capped: boolean;
};

const QUOTES_SHOWN = 6;

/** 新しい順に取れたプール（作成日時のあるもの）から、傾向を数える。nowSec は「今」（現在の 1 時間は途中なので partial）。
 *  最古の 1 時間は、件数の上限で打ち切られているときだけ partial（上限に届かず全部取れていれば端ではない） */
export function newestTrend(pools: readonly NewestPool[], nowSec: number, max = NEWEST_MAX): NewestTrend {
  const dated = pools.filter((p) => p.createdAt !== null && p.createdAt <= nowSec).slice(0, max);
  const count = dated.length;
  const capped = pools.filter((p) => p.createdAt !== null && p.createdAt <= nowSec).length >= max;
  const times = dated.map((p) => p.createdAt as number);
  const oldest = count ? Math.min(...times) : null;
  const spanSec = oldest === null ? null : Math.max(0, nowSec - oldest);
  const perHour = spanSec !== null && spanSec >= 60 ? count / (spanSec / 3600) : null;

  const byQuote = new Map<string, number>();
  let other = 0;
  for (const p of dated) {
    if (!p.tracked) {
      other += 1;
      continue;
    }
    byQuote.set(p.quotedIn, (byQuote.get(p.quotedIn) ?? 0) + 1);
  }
  const ranked = [...byQuote.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const quotes = ranked.slice(0, QUOTES_SHOWN).map(([symbol, c]) => ({ symbol, count: c }));
  for (const [, c] of ranked.slice(QUOTES_SHOWN)) other += c;

  const hourly: TrendHour[] = [];
  if (oldest !== null) {
    const first = Math.floor(oldest / 3600) * 3600;
    const last = Math.floor(nowSec / 3600) * 3600;
    const counts = new Map<number, number>();
    for (const s of times) counts.set(Math.floor(s / 3600) * 3600, (counts.get(Math.floor(s / 3600) * 3600) ?? 0) + 1);
    for (let t = Math.max(first, last - (TREND_MAX_HOURS - 1) * 3600); t <= last; t += 3600) {
      hourly.push({ t, count: counts.get(t) ?? 0, partial: t === last || (capped && t === first) });
    }
  }

  const lowCount = dated.filter((p) => p.reserve < TREND_LOW_USD).length;
  return {
    count,
    spanSec,
    perHour,
    quotes,
    other,
    hourly,
    totalReserve: dated.reduce((s, p) => s + p.reserve, 0),
    totalVol24: dated.reduce((s, p) => s + p.vol24, 0),
    lowCount,
    lowShare: count ? lowCount / count : null,
    capped,
  };
}

/** 経過秒を、日・時間・分の部品にする（表示は辞書側）。2 日以上は日と時間、1 時間以上は時間と分、それ未満は分 */
export function spanParts(sec: number): { d: number; h: number; m: number } {
  const m = Math.max(1, Math.round(sec / 60));
  if (m >= 48 * 60) return { d: Math.floor(m / 1440), h: Math.floor((m % 1440) / 60), m: 0 };
  return { d: 0, h: Math.floor(m / 60), m: m % 60 };
}

/** 1 時間あたりの件数の表示: 10 以上は整数、未満は小数 1 桁 */
export const rateText = (perHour: number): string => (perHour >= 10 ? String(Math.round(perHour)) : (Math.round(perHour * 10) / 10).toString());

/** 36 時間のチャートを、中心（出来高の急増の位置）の周りの size 本に切り出す。端では窓をずらして常に size 本（全体より長ければ全部） */
export function sliceAround(length: number, center: number, size: number): { start: number; end: number } {
  if (size >= length) return { start: 0, end: length };
  const start = Math.min(Math.max(0, center - Math.floor(size / 3)), length - size);
  return { start, end: start + size };
}
