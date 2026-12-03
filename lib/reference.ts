// 参照価格: /derivatives?rwa_ids=<id> から、直近 15 分に約定のある無期限先物の出来高上位 5 市場。
import { cgGet } from "./coingecko";
import type { Reference } from "./types";

export type DerivativeRow = {
  market?: string;
  contract_type?: string;
  price?: string | number | null;
  volume_24h?: string | number | null;
  /** unix 秒 */
  last_traded_at?: number | null;
};

const f = (x: unknown): number | null => {
  const n = typeof x === "string" || typeof x === "number" ? Number(x) : NaN;
  return Number.isFinite(n) ? n : null;
};

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export const MIN_BAND_BPS = 10;
const FRESH_SEC = 15 * 60;
const TOP_N = 5;

/** 取れる市場が無ければ null（推定値で埋めない） */
export function computeReference(rows: DerivativeRow[], nowSec: number): Reference | null {
  const fresh = rows
    .filter((r) => r.contract_type === "perpetual")
    .map((r) => ({ market: r.market ?? "?", price: f(r.price), vol: f(r.volume_24h) ?? 0, at: r.last_traded_at ?? 0 }))
    .filter((r): r is { market: string; price: number; vol: number; at: number } =>
      r.price !== null && r.price > 0 && nowSec - r.at < FRESH_SEC,
    );
  if (fresh.length === 0) return null;
  const top = [...fresh].sort((a, b) => b.vol - a.vol).slice(0, TOP_N);
  const prices = top.map((r) => r.price);
  const mid = median(prices);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const spread = Math.max(Math.abs(min / mid - 1), Math.abs(max / mid - 1)) * 1e4;
  return {
    price: mid,
    min,
    max,
    bandBps: Math.max(MIN_BAND_BPS, spread),
    markets: top.map((r) => r.market),
    nFresh: fresh.length,
  };
}

export async function fetchReference(rwaId: string, nowSec = Math.floor(Date.now() / 1000)): Promise<Reference | null> {
  const { data } = await cgGet<DerivativeRow[]>("/derivatives", { rwa_ids: rwaId }, 60_000);
  return computeReference(Array.isArray(data) ? data : [], nowSec);
}
