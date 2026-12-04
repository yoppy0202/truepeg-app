// 資金の流れ: 株トークンを建値（quote）にしているプールの集計。
// megafilter?quote_token_preset=rwa_stock を残高順に最大 5 ページ（5 分キャッシュ）。
import { cgGet } from "./coingecko";
import { snapshotStore } from "./board";
import { loadUniverse } from "./universe";

export type FlowPool = {
  address: string;
  name: string;
  quoteMint: string | null;
  quoteSymbol: string;
  dex: string | null;
  reserve: number;
  vol24: number;
  createdAt: number | null;
};

export type FlowStock = {
  /** 建値にされている株トークン。対象銘柄でなければ名前だけ */
  symbol: string;
  mint: string | null;
  /** 対象（本物の xStocks）の銘柄か */
  tracked: boolean;
  /** 詳細ページを開ける（Board の対象に入っている）か。false ならリンクを付けない */
  listed: boolean;
  /** 台帳にはあるが Board の対象外のときの理由（例: largest USD pool has under $10k liquidity）。それ以外は null */
  unlistedReason: string | null;
  pools: number;
  reserve: number;
  vol24: number;
  /** その株トークン自身の対 USD プール（最大）の残高。対象外なら null */
  ownReserve: number | null;
  /** 建値として流れた 24h 出来高 ÷ その株トークン自身の残高。分母が無ければ null */
  ratio: number | null;
};

export type Flow = {
  asOf: number;
  stocks: FlowStock[];
  recent: FlowPool[];
  pages: number;
  stale: boolean;
};

type Item = {
  attributes?: {
    address?: string;
    name?: string;
    reserve_in_usd?: string | number | null;
    volume_usd?: { h24?: string | number | null };
    pool_created_at?: string | null;
  };
  relationships?: { quote_token?: { data?: { id?: string } }; dex?: { data?: { id?: string } } };
};

const n = (x: unknown) => {
  const v = typeof x === "string" || typeof x === "number" ? Number(x) : NaN;
  return Number.isFinite(v) ? v : 0;
};

export function parseFlowPools(items: Item[]): FlowPool[] {
  const out: FlowPool[] = [];
  for (const d of items) {
    const a = d.attributes ?? {};
    if (!a.address) continue;
    const name = a.name ?? "";
    const qid = d.relationships?.quote_token?.data?.id ?? "";
    const created = a.pool_created_at ? Date.parse(a.pool_created_at) / 1000 : NaN;
    out.push({
      address: a.address,
      name,
      quoteMint: qid ? qid.split("_").slice(1).join("_") || null : null,
      quoteSymbol: name.split(" / ")[1]?.split(" ")[0] ?? "?",
      dex: d.relationships?.dex?.data?.id ?? null,
      reserve: n(a.reserve_in_usd),
      vol24: n(a.volume_usd?.h24),
      createdAt: Number.isFinite(created) ? created : null,
    });
  }
  return out;
}

/**
 * 株トークンごとの集計。ownReserveByMint は対象銘柄の「自身の対 USD プール残高」。
 * 対象外の株トークン（本物の判定ができないもの）は、名前でまとめるだけで比は出さない。
 */
export function aggregateFlow(
  pools: FlowPool[],
  tickerByMint: ReadonlyMap<string, string>,
  ownReserveByMint: ReadonlyMap<string, number>,
  nowSec: number,
  /** Board の対象の mint と、対象外の理由（mint ごと）。省略時は台帳にあれば対象とみなす */
  board?: { mints: ReadonlySet<string>; reasons: ReadonlyMap<string, string> },
): { stocks: FlowStock[]; recent: FlowPool[] } {
  const by = new Map<string, FlowStock>();
  for (const p of pools) {
    const tracked = !!p.quoteMint && tickerByMint.has(p.quoteMint);
    const key = tracked ? (p.quoteMint as string) : `name:${p.quoteSymbol}`;
    let s = by.get(key);
    if (!s) {
      const own = tracked ? (ownReserveByMint.get(p.quoteMint as string) ?? null) : null;
      s = {
        symbol: tracked ? (tickerByMint.get(p.quoteMint as string) as string) : p.quoteSymbol,
        mint: tracked ? p.quoteMint : null,
        tracked,
        listed: tracked && (board ? board.mints.has(p.quoteMint as string) : true),
        unlistedReason: tracked && board && !board.mints.has(p.quoteMint as string) ? (board.reasons.get(p.quoteMint as string) ?? "not on the Board") : null,
        pools: 0,
        reserve: 0,
        vol24: 0,
        ownReserve: own,
        ratio: null,
      };
      by.set(key, s);
    }
    s.pools += 1;
    s.reserve += p.reserve;
    s.vol24 += p.vol24;
  }
  const stocks = [...by.values()];
  for (const s of stocks) s.ratio = s.ownReserve && s.ownReserve > 0 ? s.vol24 / s.ownReserve : null;
  // 既定の並び: 出来高 ÷ 自身の残高の大きい順（比が出せないものは後ろ、出来高の順）
  stocks.sort((a, b) => (b.ratio ?? -1) - (a.ratio ?? -1) || b.vol24 - a.vol24);
  const recent = pools
    .filter((p) => p.createdAt !== null && nowSec - p.createdAt < 24 * 3600 && nowSec - p.createdAt >= 0)
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  return { stocks, recent };
}

const PAGES = 5;

export async function getFlow(nowSec = Math.floor(Date.now() / 1000)): Promise<Flow> {
  const uni = await loadUniverse();
  const items: Item[] = [];
  let stale = false;
  let pages = 0;
  for (let page = 1; page <= PAGES; page++) {
    const r = await cgGet<{ data?: Item[] }>(
      "/onchain/pools/megafilter",
      { networks: "solana", quote_token_preset: "rwa_stock", sort: "reserve_in_usd_desc", page, include: "dex" },
      5 * 60_000,
    );
    stale = stale || r.stale;
    const got = r.data.data ?? [];
    items.push(...got);
    pages = page;
    if (got.length === 0) break;
  }
  const { snap } = await snapshotStore().get();
  const tickerByMint = new Map(uni.ledger.map((t) => [t.mint, t.ticker]));
  const own = new Map<string, number>();
  for (const e of uni.entries) {
    const r = snap.pools[e.poolAddress]?.reserve;
    if (r) own.set(e.mint, r);
  }
  const { stocks, recent } = aggregateFlow(parseFlowPools(items), tickerByMint, own, nowSec, {
    mints: new Set(uni.entries.map((e) => e.mint)),
    reasons: new Map(uni.ledger.flatMap((t) => { const s = uni.skipped.find((x) => x.ticker === t.ticker); return s ? [[t.mint, s.reason] as [string, string]] : []; })),
  });
  return { asOf: nowSec, stocks, recent, pages, stale };
}
