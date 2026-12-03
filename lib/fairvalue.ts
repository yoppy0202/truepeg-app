// 1 株あたりの価格・乖離・誤差の内側かどうか。
import type { MarketState, Multiplier, Reference } from "./types";

/** 1 株あたり = プール価格 ÷ 有効な倍率 */
export function perShare(poolPrice: number | null, m: Multiplier | null): number | null {
  if (poolPrice === null || !m || !(m.effective > 0)) return null;
  return poolPrice / m.effective;
}

/** 乖離（bps）= 価格 ÷ 参照 − 1。参照が無ければ null（値を作らない） */
export function deviationBps(price: number | null, ref: Reference | null): number | null {
  if (price === null || !ref || !(ref.price > 0)) return null;
  return (price / ref.price - 1) * 1e4;
}

/** |乖離| が誤差幅の内側なら true（判定不能）。参照が無ければ null */
export function withinBand(dev: number | null, ref: Reference | null): boolean | null {
  if (dev === null || !ref) return null;
  return Math.abs(dev) <= ref.bandBps;
}

/**
 * 米国市場の休場日（ET の日付）。出どころ: NYSE 公式「Holidays & Trading Hours」
 * https://www.nyse.com/trade/hours-calendars（2026-12-03 に確認。2026〜2028 の表のうち 2026-12〜2027-12 を転記）。
 */
export const US_HOLIDAYS = new Set([
  "2026-12-25", // Christmas Day
  "2027-01-01", // New Year's Day
  "2027-01-18", // Martin Luther King, Jr. Day
  "2027-02-15", // Washington's Birthday
  "2027-03-26", // Good Friday
  "2027-05-31", // Memorial Day
  "2027-06-18", // Juneteenth (observed)
  "2027-07-05", // Independence Day (observed)
  "2027-09-06", // Labor Day
  "2027-11-25", // Thanksgiving Day
  "2027-12-24", // Christmas Day (observed)
]);
/** 短縮日（ET の日付）→ 取引時間の終わり（ET の 0 時からの分）。NYSE 公式: 各市場 13:00 ET に早期終了 */
export const US_EARLY_CLOSE: Record<string, number> = {
  "2026-11-27": 13 * 60, // day after Thanksgiving
  "2026-12-24": 13 * 60,
  "2027-11-26": 13 * 60, // day after Thanksgiving
};
/**
 * 短縮日の時間外（late session）の終わり。NYSE 公式の脚注: NYSE American / Arca / National / Texas の late session は 17:00 ET に終わる。
 * Nasdaq は一次資料で未確認（取得がタイムアウト）。短縮日の late session の開始時刻も公式に明記が無く、13:00 ET からと読んでいる。
 */
export const EARLY_CLOSE_LATE_END = 17 * 60;
/** この日付までの休場日・短縮日を確認済み。これ以降は曜日と時刻だけで判定する */
export const CALENDAR_VERIFIED_THROUGH = "2027-12-31";

/**
 * 米国市場の状態（NYSE/Nasdaq）。取引時間 9:30–16:00 ET、時間外 4:00–9:30 と 16:00–20:00、それ以外と週末・休場日は休場。
 * 短縮日は取引時間が 13:00 ET に終わり、その後の時間外は 17:00 ET まで（NYSE 系。Nasdaq は未確認）。
 */
export function marketState(nowMs: number): MarketState {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(nowMs));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wd = get("weekday");
  if (wd === "Sat" || wd === "Sun") return "closed";
  const date = `${get("year")}-${get("month")}-${get("day")}`;
  if (US_HOLIDAYS.has(date)) return "closed";
  const min = Number(get("hour")) * 60 + Number(get("minute"));
  const early = US_EARLY_CLOSE[date];
  const regularEnd = early ?? 960;
  const extendedEnd = early ? EARLY_CLOSE_LATE_END : 1200;
  if (min >= 570 && min < regularEnd) return "regular";
  if ((min >= 240 && min < 570) || (min >= regularEnd && min < extendedEnd)) return "extended";
  return "closed";
}

export const THIN_RESERVE_USD = 50_000;

/** 価格の信頼度の印。印の付いた銘柄は乖離を強調しない */
export function qualityFlags(reserveUsd: number | null, tradesH1: number | null): { thin: boolean; old: boolean } {
  return {
    thin: reserveUsd !== null && reserveUsd < THIN_RESERVE_USD,
    // 約定数が分からないときは「古い」と決めつけない
    old: tradesH1 !== null && tradesH1 === 0,
  };
}
