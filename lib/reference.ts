// 参照価格: /derivatives から、直近 15 分に約定のある無期限先物の出来高上位 5 市場。
// 19 銘柄ぶんを rwa_ids にまとめて渡し、per_page=250 でページ送りする（2026-12-03 実測: 5 回で 1,028 行。銘柄別に呼んだ場合と行数が一致）。
import { cgGet } from "./coingecko";
import type { Reference } from "./types";

export type DerivativeRow = {
  market?: string;
  rwa_id?: string | null;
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

import { MIN_BAND_BPS, REF_FRESH_MIN, REF_TOP_N } from "./params";

export { MIN_BAND_BPS };
const FRESH_SEC = REF_FRESH_MIN * 60;
const TOP_N = REF_TOP_N;
const PER_PAGE = 250;
const MAX_PAGES = 14;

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
    components: top.map((r) => ({ market: r.market, price: r.price, volume24h: r.vol, ageSec: Math.max(0, nowSec - r.at) })),
    ageSec: median(top.map((r) => Math.max(0, nowSec - r.at))),
    nFresh: fresh.length,
  };
}

/** 行を rwa_id ごとに分けて、銘柄ごとの参照を作る。行が無い・古い銘柄は null */
export function referencesByRwa(rows: DerivativeRow[], rwaIds: string[], nowSec: number): Map<string, Reference | null> {
  const by = new Map<string, DerivativeRow[]>();
  for (const r of rows) {
    if (!r.rwa_id) continue;
    (by.get(r.rwa_id) ?? by.set(r.rwa_id, []).get(r.rwa_id)!).push(r);
  }
  return new Map(rwaIds.map((id) => [id, computeReference(by.get(id) ?? [], nowSec)]));
}

/** 全銘柄の無期限先物の行を、取れるだけ取る（キャッシュなし・古いキャッシュへの逃げなし）。呼び出しは 1 + ページ数 回ではなくページ数だけ */
export async function fetchDerivativeRows(rwaIds: string[]): Promise<DerivativeRow[]> {
  const rows: DerivativeRow[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { data } = await cgGet<DerivativeRow[]>(
      "/derivatives",
      { rwa_ids: rwaIds.join(","), contract_type: "perpetual", per_page: PER_PAGE, order: "volume_desc", page },
      0,
      false,
    );
    const got = Array.isArray(data) ? data : [];
    rows.push(...got);
    if (got.length < PER_PAGE) return rows;
  }
  // 原因の切り分け用に、取れた行数と別の行の数だけ添える（値・URL は出さない）
  const distinct = new Set(rows.map((r) => `${r.market}|${r.rwa_id}|${r.contract_type}`)).size;
  throw new Error(`derivatives: ${MAX_PAGES} ページで終わらない（rows ${rows.length}, distinct ${distinct}）`);
}
