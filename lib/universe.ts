// 対象の xStocks は CoinGecko の RWA 台帳から作る（固定のリストは持たない）。
// 台帳の発行体 xstocks-ecosystem のトークンのうち、Solana の mint が「Xs」で始まるものすべてが候補。
// 一覧に出すのは、その mint を base に持つ USD 建てプールで残高 $10k 以上があるもの。名前だけで拾わない（BRK.Bx の偽物: 価格 $0.01）。
// 呼び出し（6〜24 時間キャッシュ）: 台帳 1 + 台帳の詳細 129 + 各 mint の最大プール 5 + 候補の全プール約 30 = 約 170 回。
import { cgGet } from "./coingecko";
import { safeIconUrl } from "./icon";
import type { UniverseEntry } from "./types";

const ISSUER = "xstocks-ecosystem";

/** 残高がこれ未満のプールは価格の計算に使わない */
import { MIN_RESERVE_USD } from "./params";
export { MIN_RESERVE_USD };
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
  attributes?: {
    address?: string;
    name?: string;
    reserve_in_usd?: string | number | null;
    transactions?: { h1?: { buys?: number; sells?: number } };
  };
  relationships?: { base_token?: { data?: { id?: string } } };
};

export type PoolCandidate = {
  address: string;
  name: string;
  quote: string;
  reserve: number;
  mint: string | null;
  /** 直近 1 時間の約定数（買い + 売り）。分からなければ null */
  tradesH1: number | null;
};

const tradesOf = (a: NonNullable<SearchPool["attributes"]>): number | null => {
  const h1 = a.transactions?.h1;
  return h1 ? (h1.buys ?? 0) + (h1.sells ?? 0) : null;
};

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
      tradesH1: tradesOf(a),
    });
  }
  return out;
}

/**
 * 本物の mint の USD 建てプール（残高 $10k 以上）から 1 つ選ぶ。
 * 「直近 1 時間に約定があるプールの中で残高が最大」。約定のあるプールが 1 つも無ければ「残高が最大」に戻す（その行は Stale price のまま）。
 * 理由（2026-12-03 の実測）: CoinGecko の残高（reserve_in_usd）は、実際には空のプールでも大きく出ることがある。
 * CMCSAx の Orca プールは CoinGecko で $157,014 だが、ボールトの実残高は約 $0.06・アクティブな流動性 0・24 時間の約定 0 件で、価格は市場の 1,600 倍だった。
 * 条件を満たすものが無ければ null
 */
export function pickPool(cands: PoolCandidate[], ledgerMints: ReadonlySet<string>): PoolCandidate | null {
  const ok = cands
    .filter((c) => isGenuineXStock(c.mint, ledgerMints) && USD_QUOTES.has(c.quote) && c.reserve >= MIN_RESERVE_USD)
    .sort((a, b) => b.reserve - a.reserve);
  return ok.find((c) => (c.tradesH1 ?? 0) > 0) ?? ok[0] ?? null;
}

/** ある mint のトークン別プール一覧（/tokens/{mint}/pools）から、その mint を base に持つプールだけを取り出す */
export function mintPoolCandidates(mint: string, data: SearchPool[]): PoolCandidate[] {
  const out: PoolCandidate[] = [];
  for (const d of data) {
    const a = d.attributes ?? {};
    if (!a.address || d.relationships?.base_token?.data?.id !== `solana_${mint}`) continue;
    const name = a.name ?? "";
    out.push({ address: a.address, name, quote: name.split(" / ")[1]?.split(" ")[0] ?? "", reserve: Number(a.reserve_in_usd) || 0, mint, tradesH1: tradesOf(a) });
  }
  return out;
}

type LedgerDetail = { tokens?: { symbol?: string; issuer_details?: { id?: string }; platforms?: Record<string, unknown> }[] };

/** 台帳の詳細（?tokens=true）から、発行体 xstocks-ecosystem の Solana の「Xs」mint を取り出す */
export function xstocksMints(detail: unknown): { mint: string; symbol: string }[] {
  const out: { mint: string; symbol: string }[] = [];
  for (const t of (detail as LedgerDetail | null)?.tokens ?? []) {
    const a = t?.platforms?.solana;
    if (t?.issuer_details?.id === ISSUER && typeof a === "string" && a.startsWith("Xs") && BASE58.test(a)) {
      out.push({ mint: a, symbol: t.symbol ?? "" });
    }
  }
  return out;
}

const SIX_HOURS = 6 * 3600_000;
const DAY = 24 * 3600_000;
const MULTI_TOKENS = 30;
const CONCURRENCY = 8;

export type LedgerToken = { ticker: string; mint: string; rwaId: string; symbol: string; /** CoinGecko の RWA 一覧の名前（会社名など） */ name?: string; /** アイコンの URL（tokens/multi の image_url。許可した配信元だけ） */ iconUrl?: string };
export type UniverseResult = {
  entries: UniverseEntry[];
  /** 台帳の xStocks のうち一覧に出さないもの（理由つき） */
  skipped: { ticker: string; reason: string }[];
  /** 台帳の xStocks（Solana の Xs mint）すべて。資金の流れで「対象外」と誤表示しないために使う */
  ledger: LedgerToken[];
  stale: boolean;
};

/** 同時 CONCURRENCY 本で順に処理する。1 件の失敗は null にして続ける */
async function pool<T, R>(items: T[], fn: (x: T) => Promise<R>): Promise<(R | null)[]> {
  const out: (R | null)[] = new Array(items.length).fill(null);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        try {
          out[i] = await fn(items[i]);
        } catch {
          out[i] = null;
        }
      }
    }),
  );
  return out;
}

type TokenMultiItem = {
  attributes?: { address?: string; symbol?: string; image_url?: string };
  relationships?: { top_pools?: { data?: { id?: string }[] } };
};
type TokenMulti = { data?: TokenMultiItem[]; included?: { id?: string; attributes?: { address?: string; reserve_in_usd?: string | number | null } }[] };

/** 銘柄の発見（台帳 → 各 mint の最大プール → 候補の全プール）。結果はキャッシュ（台帳 24h・プール 6h） */
export async function loadUniverse(): Promise<UniverseResult> {
  let stale = false;
  const markets = await cgGet<{ id?: string; symbol?: string; name?: string }[]>("/rwas/markets", { issuer: ISSUER, per_page: 250 }, DAY);
  stale = markets.stale;
  const rwas = (Array.isArray(markets.data) ? markets.data : []).filter((r) => r.id);

  const details = await pool(rwas, (r) => cgGet<unknown>(`/rwas/${encodeURIComponent(r.id as string)}`, { tokens: "true" }, DAY));
  const ledger: LedgerToken[] = [];
  const skipped: UniverseResult["skipped"] = [];
  const seen = new Set<string>();
  rwas.forEach((r, i) => {
    const d = details[i];
    if (!d) {
      skipped.push({ ticker: (r.symbol ?? r.id ?? "?").toUpperCase(), reason: "ledger detail could not be loaded" });
      return;
    }
    stale = stale || d.stale;
    const found = xstocksMints(d.data);
    if (found.length === 0) skipped.push({ ticker: (r.symbol ?? r.id ?? "?").toUpperCase(), reason: "no Solana mint starting with Xs in the CoinGecko RWA ledger" });
    for (const t of found) {
      if (seen.has(t.mint)) continue;
      seen.add(t.mint);
      ledger.push({ ticker: t.symbol, mint: t.mint, rwaId: r.id as string, symbol: r.symbol ?? "", name: r.name });
    }
  });

  // 各 mint の最大プール（30 mint ずつ）。表示名（NVDAx など）と、候補にするかの目安の残高を取る
  const topReserve = new Map<string, number | null>();
  for (let i = 0; i < ledger.length; i += MULTI_TOKENS) {
    const chunk = ledger.slice(i, i + MULTI_TOKENS);
    const r = await cgGet<TokenMulti>(
      `/onchain/networks/solana/tokens/multi/${chunk.map((t) => t.mint).join(",")}`,
      { include: "top_pools" },
      SIX_HOURS,
    );
    stale = stale || r.stale;
    const byId = new Map((r.data.included ?? []).map((p) => [p.id ?? `solana_${p.attributes?.address}`, Number(p.attributes?.reserve_in_usd) || 0]));
    for (const d of r.data.data ?? []) {
      const mint = d.attributes?.address;
      const t = chunk.find((c) => c.mint === mint);
      if (!mint || !t) continue;
      if (d.attributes?.symbol) t.ticker = d.attributes.symbol;
      t.iconUrl = safeIconUrl(d.attributes?.image_url);
      const pid = d.relationships?.top_pools?.data?.[0]?.id;
      topReserve.set(mint, pid ? (byId.get(pid) ?? null) : null);
    }
  }

  const ledgerMints = new Set(ledger.map((t) => t.mint));
  // 最大プールが USD 建てとは限らない（SPYx など）ので、プールが 1 つでもある mint は全プールを見て、USD 建ての最大が $10k 以上かを決める
  const candidates = ledger.filter((t) => topReserve.get(t.mint) != null);
  const usdMax = new Map<string, number>();
  const picked = await pool(candidates, async (t) => {
    const r = await cgGet<{ data?: SearchPool[] }>(`/onchain/networks/solana/tokens/${t.mint}/pools`, { page: 1 }, SIX_HOURS);
    stale = stale || r.stale;
    const cands = mintPoolCandidates(t.mint, r.data.data ?? []);
    usdMax.set(t.mint, Math.max(0, ...cands.filter((c) => USD_QUOTES.has(c.quote)).map((c) => c.reserve)));
    return pickPool(cands, ledgerMints);
  });

  const entries: (UniverseEntry & { reserve: number })[] = [];
  const pickedBy = new Map(candidates.map((t, i) => [t.mint, picked[i]]));
  for (const t of ledger) {
    const p = pickedBy.get(t.mint);
    if (p) {
      entries.push({ ticker: t.ticker, symbol: t.symbol, name: t.name, iconUrl: t.iconUrl, rwaId: t.rwaId, mint: t.mint, poolAddress: p.address, poolName: p.name, reserve: p.reserve });
    } else if (!usdMax.has(t.mint)) {
      skipped.push({ ticker: t.ticker, reason: "no pool found on CoinGecko" });
    } else if ((usdMax.get(t.mint) ?? 0) === 0) {
      skipped.push({ ticker: t.ticker, reason: "no USD pool" });
    } else {
      skipped.push({ ticker: t.ticker, reason: "largest USD pool has under $10k liquidity" });
    }
  }
  entries.sort((a, b) => b.reserve - a.reserve);
  return { entries: entries.map(({ reserve: _r, ...e }) => e), skipped, ledger, stale };
}

