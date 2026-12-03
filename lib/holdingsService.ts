// 保有の確認のサーバー側の組み立て（読み取りのみ。署名・送金の要求はしない）。
import { mintInfos, snapshotStore } from "./board";
import { computeHolding, fetchTokenAccounts, sumByMint, type Holding } from "./holdings";
import { quoteSellRaw } from "./jupiter";
import { estimateSell, type SellEstimate } from "./sellEstimate";
import { loadUniverse } from "./universe";

export type HoldingsResult = {
  address: string;
  asOf: number;
  stale: boolean;
  holdings: Holding[];
  /** sellFull: 全量が売れる銘柄だけの合計。全銘柄が全量で見積もれたときだけ allFull = true */
  totals: { valuePool: number; valueRef: number | null; sellFull: number | null; allFull: boolean };
};

/** 見積もりを取る最大銘柄数（Jupiter のキー無しは約 0.5 回/秒なので、評価額の大きい順に絞る） */
const MAX_QUOTES = 6;
/** これ未満（USD）の保有は見積もりを取らない */
const TINY_USD = 5;

export async function getHoldings(address: string, withQuotes = true): Promise<HoldingsResult> {
  const uni = await loadUniverse();
  const byMint = new Map(uni.entries.map((e) => [e.mint, e]));
  const [accounts, { snap, fresh }, infos] = await Promise.all([
    fetchTokenAccounts(address),
    snapshotStore().get(),
    mintInfos(uni.entries.map((e) => e.mint)),
  ]);
  const amounts = sumByMint(accounts, new Set(byMint.keys()));

  const rows: (Omit<Holding, "sell" | "tiny"> & { amountRaw: bigint; decimals: number })[] = [];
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
    let sell: SellEstimate | null = null;
    const e = byMint.get(r.mint)!;
    const info = infos.get(r.mint);
    const poolPrice = snap.pools[e.poolAddress]?.price ?? null;
    if (withQuotes && !tiny && quoted < MAX_QUOTES && r.amountRaw > 0n && info?.multiplier && poolPrice) {
      quoted++;
      sell = await estimateSell({
        amountRaw: r.amountRaw,
        decimals: r.decimals,
        multiplier: info.multiplier,
        poolPrice,
        refPrice: snap.refs[e.rwaId]?.price ?? null,
        valueUsd: r.valuePool ?? 0,
        quote: (raw) => quoteSellRaw(r.mint, raw),
      });
    }
    const { amountRaw: _a, decimals: _d, ...h } = r;
    holdings.push({ ...h, sell, tiny });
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
      sellFull: holdings.some((h) => h.sell?.kind === "full") ? sum((h) => (h.sell?.kind === "full" ? h.sell.received : null)) : null,
      allFull: holdings.length > 0 && holdings.every((h) => h.tiny || h.sell?.kind === "full"),
    },
  };
}
