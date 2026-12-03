// 保有の確認のサーバー側の組み立て（読み取りのみ。署名・送金の要求はしない）。
import { mintInfos, snapshotStore } from "./board";
import { computeHolding, fetchTokenAccounts, sumByMint, type Holding } from "./holdings";
import { quoteSellRaw } from "./jupiter";
import { loadUniverse } from "./universe";

export type HoldingsResult = {
  address: string;
  asOf: number;
  stale: boolean;
  holdings: Holding[];
  totals: { valuePool: number; valueRef: number | null; sellQuote: number | null };
};

/** 見積もりを取る最大銘柄数（Jupiter のキー無しは約 0.5 回/秒なので、評価額の大きい順に絞る） */
const MAX_QUOTES = 6;
/** これ未満（USD）の保有は見積もりを取らない */
const TINY_USD = 5;

export async function getHoldings(address: string): Promise<HoldingsResult> {
  const uni = await loadUniverse();
  const byMint = new Map(uni.entries.map((e) => [e.mint, e]));
  const [accounts, { snap, fresh }, infos] = await Promise.all([
    fetchTokenAccounts(address),
    snapshotStore().get(),
    mintInfos(uni.entries.map((e) => e.mint)),
  ]);
  const amounts = sumByMint(accounts, new Set(byMint.keys()));

  const rows: (Omit<Holding, "sellQuote" | "sellNote" | "tiny"> & { amountRaw: bigint; decimals: number })[] = [];
  for (const [mint, amountRaw] of amounts) {
    const e = byMint.get(mint)!;
    const info = infos.get(mint);
    if (!info) continue;
    const h = computeHolding({
      ticker: e.ticker,
      mint,
      amountRaw,
      decimals: info.decimals,
      multiplier: info.multiplier,
      poolPrice: snap.pools[e.poolAddress]?.price ?? null,
      reference: snap.refs[e.rwaId] ?? null,
    });
    rows.push({ ...h, amountRaw, decimals: info.decimals });
  }
  rows.sort((a, b) => (b.valuePool ?? 0) - (a.valuePool ?? 0));

  const holdings: Holding[] = [];
  let quoted = 0;
  for (const r of rows) {
    const tiny = r.valuePool !== null && r.valuePool < TINY_USD;
    let sellQuote: number | null = null;
    let sellNote: string | null = null;
    if (!tiny && quoted < MAX_QUOTES && r.amountRaw > 0n) {
      quoted++;
      const q = await quoteSellRaw(r.mint, Number(r.amountRaw));
      sellQuote = q.out === null ? null : q.out / 1e6;
      sellNote = q.reason;
    }
    const { amountRaw: _a, decimals: _d, ...h } = r;
    holdings.push({ ...h, sellQuote, sellNote, tiny });
  }

  const sum = (f: (h: Holding) => number | null) => holdings.reduce((s, h) => s + (f(h) ?? 0), 0);
  return {
    address,
    asOf: snap.asOf,
    stale: !fresh,
    holdings,
    totals: {
      valuePool: sum((h) => h.valuePool),
      valueRef: holdings.some((h) => h.valueRef !== null) ? sum((h) => h.valueRef) : null,
      sellQuote: holdings.some((h) => h.sellQuote !== null) ? sum((h) => h.sellQuote) : null,
    },
  };
}
