// 一覧（Board）の組み立て。キャッシュ: 銘柄の発見 6h、プール価格 60s、先物 60s、倍率 5 分。
import { BudgetExceeded, callsToday, cgGet, dailyLimit } from "./coingecko";
import { deviationBps, marketState, perShare, withinBand } from "./fairvalue";
import { fetchReference } from "./reference";
import { effectiveMultiplier, fetchMultipliers } from "./solana";
import { MIN_RESERVE_USD, loadUniverse } from "./universe";
import type { Board, BoardRow, Multiplier, Reference } from "./types";

type PoolAttr = {
  address?: string;
  base_token_price_usd?: string | number | null;
  reserve_in_usd?: string | number | null;
};

const g = globalThis as unknown as { __mult?: { at: number; map: Map<string, Multiplier | null> } };
const MULT_TTL = 5 * 60_000;

async function multipliers(mints: string[]): Promise<Map<string, Multiplier | null>> {
  const c = g.__mult;
  const nowSec = Math.floor(Date.now() / 1000);
  if (c && Date.now() - c.at < MULT_TTL) {
    // 有効時刻をまたぐ可能性があるので、保存した生の値から有効な倍率だけ計算し直す
    return new Map([...c.map].map(([k, m]) => [k, m && effectiveMultiplier(m.stored, m.next, m.effectiveAt, nowSec)]));
  }
  const map = await fetchMultipliers(mints, nowSec);
  g.__mult = { at: Date.now(), map };
  return map;
}

const num = (x: unknown): number | null => {
  const n = typeof x === "string" || typeof x === "number" ? Number(x) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

export async function buildBoard(now = Date.now()): Promise<Board> {
  const warnings: string[] = [];
  const nowSec = Math.floor(now / 1000);
  const uni = await loadUniverse();
  let stale = uni.stale;
  for (const s of uni.skipped) warnings.push(`${s.ticker}: ${s.reason}`);

  const addrs = uni.entries.map((e) => e.poolAddress);
  const pools = new Map<string, PoolAttr>();
  try {
    const r = await cgGet<{ data?: { attributes?: PoolAttr }[] }>(
      `/onchain/networks/solana/pools/multi/${addrs.join(",")}`,
      {},
      60_000,
    );
    stale = stale || r.stale;
    for (const d of r.data?.data ?? []) if (d.attributes?.address) pools.set(d.attributes.address, d.attributes);
  } catch (e) {
    if (e instanceof BudgetExceeded) warnings.push("CoinGecko の 1 日の呼び出し上限に達したため、プール価格を更新できない");
    else throw e;
  }

  let mults = new Map<string, Multiplier | null>();
  try {
    mults = await multipliers(uni.entries.map((e) => e.mint));
  } catch (e) {
    warnings.push(`Solana RPC: ${(e as Error).message}`);
  }

  const refs = await Promise.all(
    uni.entries.map(async (e): Promise<Reference | null> => {
      try {
        return await fetchReference(e.rwaId, nowSec);
      } catch (err) {
        if (!(err instanceof BudgetExceeded)) warnings.push(`${e.ticker}: 先物の取得に失敗`);
        return null;
      }
    }),
  );

  const rows: BoardRow[] = uni.entries.map((e, i) => {
    const p = pools.get(e.poolAddress);
    const reserve = num(p?.reserve_in_usd);
    const thin = reserve !== null && reserve < MIN_RESERVE_USD;
    const poolPrice = thin ? null : num(p?.base_token_price_usd);
    const m = mults.get(e.mint) ?? null;
    const ref = refs[i];
    const ps = perShare(poolPrice, m);
    const dev = deviationBps(ps, ref);
    return {
      ticker: e.ticker,
      mint: e.mint,
      poolAddress: e.poolAddress,
      poolName: e.poolName,
      poolPrice,
      reserveUsd: reserve,
      multiplier: m,
      perShare: ps,
      reference: ref,
      deviationBps: dev,
      rawDeviationBps: deviationBps(poolPrice, ref),
      withinBand: withinBand(dev, ref),
      secondsToChange: m?.pending ? m.effectiveAt - nowSec : null,
      thinPool: thin,
    };
  });

  return {
    asOf: nowSec,
    marketState: marketState(now),
    rows,
    stale,
    warnings,
    cgCalls: { today: callsToday(), limit: dailyLimit() },
  };
}
