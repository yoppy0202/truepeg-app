// 資金の流れ: 株トークンを建値（quote）にしているプールの集計。
// megafilter?quote_token_preset=rwa_stock を残高順に最大 5 ページ + 作成日時の新しい順に最大 5 ページ（1 ページ 20 件 = 最大 100 件）。
// 新しい順の 1〜2 ページは 5 分、3 ページ目以降は 10 分キャッシュ（呼び出しの増えを抑える）。
import { cgGet } from "./coingecko";
import { snapshotStore } from "./board";
import { loadUniverse } from "./universe";
import { NEWEST_MAX, newestTrend, type NewestTrend } from "./flowTrend";

export type FlowPool = {
  address: string;
  name: string;
  quoteMint: string | null;
  /** プールの主役のトークン（名前が [invalid] のときの表示に使うミント） */
  baseMint?: string | null;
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
  /** 作成日時の新しい順に最大 NEWEST_MAX 件（画面は先頭 NEWEST_SHOWN 件を出し、残りは「すべて表示」） */
  newest: NewestPool[];
  /** 取れた新しい順のプールの中で数えた件数。先頭 NEWEST_PAGES ページまでなので、範囲いっぱいなら atLeast */
  counts: NewestCounts;
  /** 取れたプールだけから数えた傾向（件数・1 時間あたり・建値の株トークン・時間ごと・合計） */
  trend: NewestTrend;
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
  relationships?: { base_token?: { data?: { id?: string } }; quote_token?: { data?: { id?: string } }; dex?: { data?: { id?: string } } };
};

const n = (x: unknown) => {
  const v = typeof x === "string" || typeof x === "number" ? Number(x) : NaN;
  return Number.isFinite(v) ? v : 0;
};

export type NewestPool = FlowPool & { quotedIn: string; tracked: boolean };
export type NewestCounts = { h24: number; d7: number; atLeast24: boolean; atLeast7: boolean; /** 数えた（取れた）プールの数 */ scanned: number; /** 取れた中で一番古いものの経過秒。取れなければ null */ oldestAgeSec: number | null };
export const NEWEST_SHOWN = 10;
export const NEWEST_PAGES = 5;
const NEWEST_PER_PAGE = 20;
/** 新しい順の 3 ページ目以降のキャッシュ（ミリ秒）。1〜2 ページ目は 5 分 */
const NEWEST_DEEP_TTL_MS = 10 * 60_000;

/** 作成日時の新しい順に並べ、上から limit 件と、24 時間・7 日の件数を返す。作成日時が無いものは数えない。
 *  取った範囲の一番古いものがまだ期間内なら、その先にも期間内のものがありうるので atLeast */
export function newestPools(
  pools: FlowPool[],
  tickerByMint: ReadonlyMap<string, string>,
  nowSec: number,
  limit = NEWEST_MAX,
): { newest: NewestPool[]; counts: NewestCounts } {
  const dated = pools.filter((p) => p.createdAt !== null && p.createdAt <= nowSec).sort((a, b) => (b.createdAt as number) - (a.createdAt as number));
  const within = (sec: number) => dated.filter((p) => nowSec - (p.createdAt as number) < sec).length;
  const oldest = dated.length ? (dated[dated.length - 1].createdAt as number) : null;
  const newest = dated.slice(0, limit).map((p) => {
    const tracked = !!p.quoteMint && tickerByMint.has(p.quoteMint);
    return { ...p, quotedIn: tracked ? (tickerByMint.get(p.quoteMint as string) as string) : p.quoteSymbol, tracked };
  });
  return {
    newest,
    counts: { h24: within(86400), d7: within(7 * 86400), atLeast24: oldest !== null && nowSec - oldest < 86400, atLeast7: oldest !== null && nowSec - oldest < 7 * 86400, scanned: dated.length, oldestAgeSec: oldest === null ? null : Math.max(0, nowSec - oldest) },
  };
}

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

/** 見出しの下の 1 行。取れた件数と一番古いものの経過時間を書く（追加の呼び出しはしない）。
 *  すべて 24 時間以内: "The 40 newest pools were all created in the last 59 minutes."
 *  24 時間より古いものが混ざる: "N created in the last 24 hours" ＋（取れた範囲に 7 日より古いものがあるときだけ）", M in the last 7 days" */
export function newestSummary(c: NewestCounts): string {
  if (c.scanned === 0 || c.oldestAgeSec === null) return "";
  if (c.h24 === c.scanned) {
    const m = Math.max(1, Math.ceil(c.oldestAgeSec / 60));
    const span = m < 60 ? plural(m, "minute") : plural(Math.ceil(m / 60), "hour");
    return `The ${c.scanned === 1 ? "newest pool was" : `${c.scanned} newest pools were all`} created in the last ${span}.`;
  }
  const week = c.oldestAgeSec > 7 * 86400 ? `, ${c.d7} in the last 7 days` : "";
  return `${c.h24} created in the last 24 hours${week}.`;
}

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
      baseMint: (d.relationships?.base_token?.data?.id ?? "").split("_").slice(1).join("_") || null,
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
): { stocks: FlowStock[] } {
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
  return { stocks };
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
  // 新しい順（作成日時の降順）。呼び出しは追加で最大 NEWEST_PAGES 回（1〜2 ページ目は 5 分、3 ページ目以降は 10 分キャッシュ）
  const fresh: Item[] = [];
  for (let page = 1; page <= NEWEST_PAGES; page++) {
    const r = await cgGet<{ data?: Item[] }>(
      "/onchain/pools/megafilter",
      { networks: "solana", quote_token_preset: "rwa_stock", sort: "pool_created_at_desc", page, include: "dex" },
      page <= 2 ? 5 * 60_000 : NEWEST_DEEP_TTL_MS,
    );
    stale = stale || r.stale;
    const got = r.data.data ?? [];
    fresh.push(...got);
    if (got.length < NEWEST_PER_PAGE) break; // 20 件未満なら、その先は無い（空の呼び出しを避ける）
  }
  const { snap } = await snapshotStore().get();
  const tickerByMint = new Map(uni.ledger.map((t) => [t.mint, t.ticker]));
  const own = new Map<string, number>();
  for (const e of uni.entries) {
    const r = snap.pools[e.poolAddress]?.reserve;
    if (r) own.set(e.mint, r);
  }
  const { stocks } = aggregateFlow(parseFlowPools(items), tickerByMint, own, nowSec, {
    mints: new Set(uni.entries.map((e) => e.mint)),
    reasons: new Map(uni.ledger.flatMap((t) => { const s = uni.skipped.find((x) => x.ticker === t.ticker); return s ? [[t.mint, s.reason] as [string, string]] : []; })),
  });
  const { newest, counts } = newestPools(parseFlowPools(fresh), tickerByMint, nowSec);
  return { asOf: nowSec, stocks, newest, counts, trend: newestTrend(newest, nowSec), pages, stale };
}
