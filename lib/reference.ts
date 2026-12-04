// 参照価格: /derivatives から、直近 15 分に約定のある無期限先物の出来高上位 5 市場。
// 19 銘柄ぶんを rwa_ids にまとめて渡し、per_page=250 でページ送りする（2026-12-03 実測: 5 回で 1,028 行。銘柄別に呼んだ場合と行数が一致）。
import { cgGet } from "./coingecko";
import type { Reference } from "./types";

export type DerivativeRow = {
  market?: string;
  symbol?: string;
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
/** 安全弁。正常時は 8 ページ（1,774 行、2026-12-04 実測） */
export const MAX_PAGES = 12;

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

/** 行を一意に決める組（2026-12-04 実測: 応答の市場 × シンボル × rwa_id × 種別で重複なし。8 ページ 1,774 行がすべて別） */
export const rowKey = (r: DerivativeRow): string => `${r.market}|${r.symbol}|${r.rwa_id}|${r.contract_type}`;

/** 行を rwa_id ごとに分けて、銘柄ごとの参照を作る。行が無い・古い銘柄は null。
 *  minRows: 銘柄ごとに最低これだけの行が無ければ null（絞り込みが効かず一部の行しか取れていないときに、足りない銘柄を推定で埋めない）。重複は取り除いてから使う */
export function referencesByRwa(rows: DerivativeRow[], rwaIds: string[], nowSec: number, minRows = 1): Map<string, Reference | null> {
  const by = new Map<string, DerivativeRow[]>();
  const seen = new Set<string>();
  for (const r of rows) {
    if (!r.rwa_id) continue;
    const k = rowKey(r);
    if (seen.has(k)) continue;
    seen.add(k);
    (by.get(r.rwa_id) ?? by.set(r.rwa_id, []).get(r.rwa_id)!).push(r);
  }
  return new Map(rwaIds.map((id) => [id, (by.get(id)?.length ?? 0) >= minRows ? computeReference(by.get(id) ?? [], nowSec) : null]));
}

/** 取得の途中で見つけた問題。null = 問題なし。
 *  - "stalled": 満杯のページなのに新しい行がほぼ増えない（重複を返している）。そこまでの行で参照を作る（失敗にしない）
 *  - "filter ignored": 1 ページ目の大半が要求していない rwa_id（絞り込みが無視されている）。要求した銘柄の行だけ使う（失敗扱い）
 *  - "page limit": 上限のページまで取っても終わらない（失敗扱い）。そこまでの行を使う */
export type DerivProblem = null | "stalled" | "filter ignored" | "page limit";
export type DerivFetch = { rows: DerivativeRow[]; problem: DerivProblem; pages: number };

/** 1 ページの行数が、これ未満の割合しか新しい行を増やさなければ打ち切る */
export const STALL_RATIO = 0.05;
/** 1 ページ目で、要求した rwa_id の行がこの割合未満なら「絞り込みが無視された」とみなす */
export const FILTER_MIN_RATIO = 0.5;

/** 全銘柄の無期限先物の行を、取れるだけ取る（キャッシュなし・古いキャッシュへの逃げなし）。page は 1 ページを取る関数（テストで差し替える） */
export async function fetchDerivativeRows(
  rwaIds: string[],
  page: (n: number) => Promise<DerivativeRow[]> = (n) =>
    cgGet<DerivativeRow[]>("/derivatives", { rwa_ids: rwaIds.join(","), contract_type: "perpetual", per_page: PER_PAGE, order: "volume_desc", page: n }, 0, false).then((r) =>
      Array.isArray(r.data) ? r.data : [],
    ),
): Promise<DerivFetch> {
  const want = new Set(rwaIds);
  const rows: DerivativeRow[] = [];
  const seen = new Set<string>();
  for (let n = 1; n <= MAX_PAGES; n++) {
    const got = await page(n);
    const mine = got.filter((r) => r.rwa_id && want.has(r.rwa_id));
    if (n === 1 && got.length > 0 && mine.length / got.length < FILTER_MIN_RATIO) {
      for (const r of mine) if (!seen.has(rowKey(r))) (seen.add(rowKey(r)), rows.push(r));
      return { rows, problem: "filter ignored", pages: n };
    }
    let added = 0;
    for (const r of mine) {
      const k = rowKey(r);
      if (seen.has(k)) continue;
      seen.add(k);
      rows.push(r);
      added++;
    }
    if (got.length < PER_PAGE) return { rows, problem: null, pages: n };
    if (added < got.length * STALL_RATIO) return { rows, problem: "stalled", pages: n };
  }
  return { rows, problem: "page limit", pages: MAX_PAGES };
}
