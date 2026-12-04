// 銘柄の詳細: プール一覧と価格差、参照の内訳、倍率、売り見積もり。
import { cgGet } from "./coingecko";
import { judge, type Judgement } from "./band";
import { perShare, qualityFlags } from "./fairvalue";
import { quoteSellRaw, sellAmountRaw, summarizeQuote, type QuoteResult, type SellQuote } from "./jupiter";
import { mintInfos, snapshotStore } from "./board";
import { MIN_RESERVE_USD, loadUniverse } from "./universe";
import { parsePool } from "./snapshot";
import { classifyLiquidity, getPoolBalances, valueOnchain, verifyingPools, type LiquidityState, type TokenBalance } from "./onchain";
import type { Multiplier, Reference } from "./types";

export type PoolRow = {
  address: string;
  name: string;
  dex: string | null;
  price: number | null;
  perShare: number | null;
  /** 表示する流動性。チェーン上で確かめられたらその値 */
  reserve: number | null;
  /** CoinGecko の表示値 */
  cgReserve: number | null;
  /** null = 確かめていない（$10k 未満） */
  liquidityState: LiquidityState | null;
  vol24: number | null;
  tradesH1: number | null;
  /** 価格差の計算に使う = 残高 $10k 以上 かつ 直近 1 時間に約定がある */
  counted: boolean;
  /** 止まっている（直近 1 時間の約定が 0 件）。価格差から外す */
  idle: boolean;
};

export type TokenDetail = {
  ticker: string;
  mint: string;
  asOf: number;
  /** 今回の取得に失敗して前回の組を使っている */
  stale: boolean;
  /** 先物の参照が取れていない。参照価格との比較だけ unavailable（プール・倍率・見積もりは出す） */
  refUnavailable: boolean;
  pools: PoolRow[];
  /** 残高 $10k 以上で直近 1 時間に約定があるプールだけでの 1 株あたり価格の最大 − 最小（USD と bps）。該当が 1 件以下なら null（比較できるプールが無い） */
  poolSpread: { usd: number; bps: number; n: number } | null;
  reference: Reference | null;
  /** 誤差幅の内訳と判定（メインのプールについて） */
  judgement: Judgement | null;
  /** 補正後の乖離（bps）とメインのプールの最後の約定の区間 */
  deviationBps: number | null;
  mainLastTrade: string | null;
  multiplier: Multiplier | null;
  /** 売り見積もり。取れなければ null（「見積もり不可」） */
  quotes: { sell1k: SellQuote | null; sell10k: SellQuote | null; notes: { sell1k: string | null; sell10k: string | null } };
};

type PoolItem = {
  attributes?: Record<string, unknown> & { address?: string; name?: string; pool_created_at?: string };
  relationships?: { base_token?: { data?: { id?: string } }; quote_token?: { data?: { id?: string } }; dex?: { data?: { id?: string } } };
};

export function spreadOf(pools: PoolRow[]): TokenDetail["poolSpread"] {
  const xs = pools.filter((p) => p.counted && p.perShare !== null).map((p) => p.perShare as number);
  if (xs.length < 2) return null;
  const min = Math.min(...xs);
  const max = Math.max(...xs);
  return { usd: max - min, bps: (max / min - 1) * 1e4, n: xs.length };
}

export async function getTokenDetail(ticker: string): Promise<TokenDetail | null> {
  const uni = await loadUniverse();
  const entry = uni.entries.find((e) => e.ticker.toLowerCase() === ticker.toLowerCase());
  if (!entry) return null;

  const [{ snap, fresh }, infos, pools] = await Promise.all([
    snapshotStore().get(),
    mintInfos([entry.mint]),
    cgGet<{ data?: PoolItem[] }>(`/onchain/networks/solana/tokens/${entry.mint}/pools`, { include: "dex", page: 1 }, 120_000),
  ]);
  const info = infos.get(entry.mint) ?? null;
  const m = info?.multiplier ?? null;

  // 表示が $10k 以上のプールだけ、チェーン上の残高を確かめる（10 分キャッシュ）
  const own = (pools.data.data ?? []).filter((d) => d.relationships?.base_token?.data?.id === `solana_${entry.mint}`);
  const toCheck = own.filter((d) => Number(d.attributes?.reserve_in_usd) >= MIN_RESERVE_USD).map((d) => String(d.attributes?.address ?? ""));
  let balances = new Map<string, TokenBalance[] | null>();
  let verifying = new Set<string>();
  try {
    balances = await getPoolBalances(toCheck);
    verifying = verifyingPools(toCheck);
  } catch {
    balances = new Map();
  }

  const rows: PoolRow[] = [];
  for (const d of own) {
    const a = d.attributes ?? {};
    const p = parsePool(a as Parameters<typeof parsePool>[0]);
    const address = String(a.address ?? "");
    let liq: { state: LiquidityState | null; usd: number | null } = { state: null, usd: p.reserve };
    if (toCheck.includes(address)) {
      const bal = balances.get(address) ?? null;
      const qMint = d.relationships?.quote_token?.data?.id?.replace(/^solana_/, "") ?? null;
      const qp = Number(a.quote_token_price_usd);
      const v = bal ? valueOnchain(bal, entry.mint, p.price, { mint: qMint, priceUsd: Number.isFinite(qp) && qp > 0 ? qp : null }) : null;
      liq = classifyLiquidity(p.reserve, v ? v.usd : null, verifying.has(address));
    }
    rows.push({
      address,
      name: String(a.name ?? ""),
      dex: d.relationships?.dex?.data?.id ?? null,
      price: p.price,
      perShare: perShare(p.price, m),
      reserve: liq.usd,
      cgReserve: p.reserve,
      liquidityState: liq.state,
      vol24: p.vol24,
      tradesH1: p.tradesH1,
      counted: (liq.usd ?? 0) >= MIN_RESERVE_USD && p.price !== null && (p.tradesH1 ?? 0) > 0,
      idle: p.tradesH1 === 0,
    });
  }
  rows.sort((a, b) => (b.reserve ?? 0) - (a.reserve ?? 0));

  const ref = snap.refs[entry.rwaId] ?? null;
  const main = snap.pools[entry.poolAddress];
  const mainPs = perShare(main?.price ?? null, m);
  const dev = mainPs !== null && ref ? (mainPs / ref.price - 1) * 1e4 : null;
  const flags = qualityFlags(main?.reserve ?? null, main?.tradesH1 ?? null);
  const judgement = main
    ? judge({ deviationBps: dev, reference: ref, changes: main.changes, lastTrade: main.lastTrade, thin: flags.thin, old: flags.old })
    : null;
  let sell1k: SellQuote | null = null;
  let sell10k: SellQuote | null = null;
  const notes: { sell1k: string | null; sell10k: string | null } = { sell1k: null, sell10k: null };
  if (info && m && main?.price) {
    for (const usd of [1000, 10_000]) {
      // 全体の上限（Busy）などで取れなくても、詳細ページ全体は落とさず、この行だけ Quote unavailable にする
      const r: QuoteResult = await quoteSellRaw(entry.mint, sellAmountRaw(usd, main.price, info.decimals)).catch(() => ({ out: null, reason: "unavailable" as const }));
      const q = r.out === null ? null : summarizeQuote(usd, r.out, main.price, info.decimals, m, ref?.price ?? null);
      if (usd === 1000) {
        sell1k = q;
        notes.sell1k = r.reason;
      } else {
        sell10k = q;
        notes.sell10k = r.reason;
      }
    }
  }

  return {
    ticker: entry.ticker,
    mint: entry.mint,
    asOf: snap.asOf,
    stale: !fresh || pools.stale,
    refUnavailable: (snap.refsState ?? "ok") === "unavailable",
    pools: rows,
    poolSpread: spreadOf(rows),
    reference: ref,
    judgement,
    deviationBps: dev,
    mainLastTrade: main?.lastTrade ?? null,
    multiplier: m,
    quotes: { sell1k, sell10k, notes },
  };
}
