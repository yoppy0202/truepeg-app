// 対象の xStocks。mint が「Xs」で始まり、かつ CoinGecko の RWA 台帳のトークンに載っているものだけ。
// 名前だけで拾わない（BRK.Bx の偽物: 価格 $0.01）。
import { cgGet } from "./coingecko";
import type { UniverseEntry } from "./types";

/** xStock のティッカー → /rwas/list の symbol */
export const TICKERS: Record<string, string> = {
  NVDAx: "nvda", TSLAx: "tsla", AAPLx: "aapl", NFLXx: "nflx", "BRK.Bx": "brk.b",
  SPYx: "spy", QQQx: "qqq", MSTRx: "mstr", STRCx: "strc", CRCLx: "crcl",
  COINx: "coin", HOODx: "hood", GOOGLx: "googl", METAx: "meta", AMZNx: "amzn",
  MSFTx: "msft", KOx: "ko", GMEx: "gme", GLDx: "gld",
};

/** 残高がこれ未満のプールは価格の計算に使わない */
export const MIN_RESERVE_USD = 10_000;
const USD_QUOTES = new Set(["USDC", "USDT", "USD1"]);
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** mint が「Xs」で始まり、台帳のトークンに載っていれば本物 */
export function isGenuineXStock(mint: string | null | undefined, ledgerMints: ReadonlySet<string>): boolean {
  return !!mint && mint.startsWith("Xs") && ledgerMints.has(mint);
}

/**
 * /rwas/{id}?tokens=true の応答から Solana の mint を集める。
 * 実応答（2026-12-03）は tokens[].platforms.solana。形が違うときだけ、アドレスらしい文字列をすべて集める。
 */
export function collectLedgerMints(detail: unknown): Set<string> {
  const out = new Set<string>();
  const tokens = (detail as { tokens?: { platforms?: Record<string, unknown> }[] } | null)?.tokens;
  if (Array.isArray(tokens)) {
    for (const t of tokens) {
      const a = t?.platforms?.solana;
      if (typeof a === "string" && BASE58.test(a)) out.add(a);
    }
    if (out.size > 0) return out;
  }
  const walk = (x: unknown) => {
    if (typeof x === "string") {
      if (BASE58.test(x)) out.add(x);
    } else if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === "object") Object.values(x).forEach(walk);
  };
  walk(detail);
  return out;
}

type SearchPool = {
  attributes?: { address?: string; name?: string; reserve_in_usd?: string | number | null };
  relationships?: { base_token?: { data?: { id?: string } } };
};

export type PoolCandidate = { address: string; name: string; quote: string; reserve: number; mint: string | null };

/** 名前検索の応答から、「<ticker> / <quote>」のプールだけを取り出す */
export function poolCandidates(ticker: string, data: SearchPool[]): PoolCandidate[] {
  const out: PoolCandidate[] = [];
  for (const d of data) {
    const a = d.attributes ?? {};
    const name = a.name ?? "";
    if (!a.address || !name.toUpperCase().startsWith(`${ticker.toUpperCase()} / `)) continue;
    const quote = name.split(" / ")[1]?.split(" ")[0] ?? "";
    const id = d.relationships?.base_token?.data?.id ?? "";
    out.push({
      address: a.address,
      name,
      quote,
      reserve: Number(a.reserve_in_usd) || 0,
      mint: id ? id.split("_").slice(1).join("_") || null : null,
    });
  }
  return out;
}

/** 本物の mint のうち、USD 建てで残高が最大のプールを選ぶ。条件を満たすものが無ければ null */
export function pickPool(cands: PoolCandidate[], ledgerMints: ReadonlySet<string>): PoolCandidate | null {
  const ok = cands
    .filter((c) => isGenuineXStock(c.mint, ledgerMints) && USD_QUOTES.has(c.quote) && c.reserve >= MIN_RESERVE_USD)
    .sort((a, b) => b.reserve - a.reserve);
  return ok[0] ?? null;
}

const SIX_HOURS = 6 * 3600_000;

export type UniverseResult = { entries: UniverseEntry[]; skipped: { ticker: string; reason: string }[]; stale: boolean };

/** 銘柄の発見（名前検索 + 台帳）。結果は 6 時間キャッシュするので、呼び出しは起動直後と 6 時間ごと */
export async function loadUniverse(): Promise<UniverseResult> {
  const list = await cgGet<{ id?: string; symbol?: string }[]>("/rwas/list", {}, SIX_HOURS);
  const sym2id = new Map<string, string>();
  for (const r of Array.isArray(list.data) ? list.data : []) {
    const s = (r.symbol ?? "").toLowerCase();
    if (s && r.id && !sym2id.has(s)) sym2id.set(s, r.id);
  }
  let stale = list.stale;
  const entries: UniverseEntry[] = [];
  const skipped: UniverseResult["skipped"] = [];
  for (const [ticker, symbol] of Object.entries(TICKERS)) {
    const rwaId = sym2id.get(symbol);
    if (!rwaId) {
      skipped.push({ ticker, reason: "not in the CoinGecko RWA ledger" });
      continue;
    }
    const [detail, search] = await Promise.all([
      cgGet<unknown>(`/rwas/${encodeURIComponent(rwaId)}`, { tokens: "true" }, SIX_HOURS),
      cgGet<{ data?: SearchPool[] }>(
        "/onchain/search/pools",
        { query: ticker, network: "solana", include: "base_token" },
        SIX_HOURS,
      ),
    ]);
    stale = stale || detail.stale || search.stale;
    const pool = pickPool(poolCandidates(ticker, search.data?.data ?? []), collectLedgerMints(detail.data));
    if (!pool || !pool.mint) {
      skipped.push({ ticker, reason: "no USD pool with $10k+ reserves for a genuine mint" });
      continue;
    }
    entries.push({ ticker, symbol, rwaId, mint: pool.mint, poolAddress: pool.address, poolName: pool.name });
  }
  return { entries, skipped, stale };
}
