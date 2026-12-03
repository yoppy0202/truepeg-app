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
 * 米国市場の状態（NYSE/Nasdaq）。取引時間 9:30–16:00 ET、時間外 4:00–9:30 と 16:00–20:00、それ以外と週末は休場。
 * 祝日は扱わない（GOTCHAS 参照）。
 */
export function marketState(nowMs: number): MarketState {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(nowMs));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wd = get("weekday");
  if (wd === "Sat" || wd === "Sun") return "closed";
  const min = Number(get("hour")) * 60 + Number(get("minute"));
  if (min >= 570 && min < 960) return "regular";
  if ((min >= 240 && min < 570) || (min >= 960 && min < 1200)) return "extended";
  return "closed";
}
