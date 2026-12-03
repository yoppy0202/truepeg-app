// 同時刻の組: プール価格（multi）と先物の参照（19 銘柄）を 1 回の更新でまとめて取り、組のまま 120 秒キャッシュする。
// 片方だけ古い値で乖離を計算しない。取得に失敗した・上限に達したときは、最後に取れた組を「◯時◯分時点」つきで返す（値は作らない）。
import { BudgetExceeded, cgGet } from "./coingecko";
import { fetchDerivativeRows, referencesByRwa } from "./reference";
import type { Reference, UniverseEntry } from "./types";

export type PoolSnap = {
  price: number | null;
  reserve: number | null;
  /** 直近 1 時間の約定数（買い + 売り）。分からなければ null */
  tradesH1: number | null;
  vol24: number | null;
};

export type Snapshot = {
  /** 組を取った時刻（unix 秒） */
  asOf: number;
  pools: Record<string, PoolSnap>;
  /** rwaId → 参照（取れなければ null） */
  refs: Record<string, Reference | null>;
};

export type SnapshotResult = {
  snap: Snapshot;
  /** false = 今回の取得に失敗（上限・通信エラー）して、前回の組を返している */
  fresh: boolean;
  reason: string | null;
};

export const SNAPSHOT_TTL_MS = 120_000;

const num = (x: unknown): number | null => {
  const n = typeof x === "string" || typeof x === "number" ? Number(x) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

type MultiAttr = {
  address?: string;
  base_token_price_usd?: string | number | null;
  reserve_in_usd?: string | number | null;
  volume_usd?: { h24?: string | number | null };
  transactions?: { h1?: { buys?: number; sells?: number } };
};

export function parsePool(a: MultiAttr): PoolSnap {
  const h1 = a.transactions?.h1;
  return {
    price: num(a.base_token_price_usd),
    reserve: num(a.reserve_in_usd),
    tradesH1: h1 ? (h1.buys ?? 0) + (h1.sells ?? 0) : null,
    vol24: num(a.volume_usd?.h24),
  };
}

/** CoinGecko から組を 1 回取る。multi 1 回 + 先物 5 ページ前後 */
export async function fetchSnapshot(entries: UniverseEntry[], now = Date.now()): Promise<Snapshot> {
  const nowSec = Math.floor(now / 1000);
  const multi = await cgGet<{ data?: { attributes?: MultiAttr }[] }>(
    `/onchain/networks/solana/pools/multi/${entries.map((e) => e.poolAddress).join(",")}`,
    {},
    0,
    false,
  );
  const rows = await fetchDerivativeRows(entries.map((e) => e.rwaId));
  const pools: Record<string, PoolSnap> = {};
  for (const d of multi.data.data ?? []) {
    if (d.attributes?.address) pools[d.attributes.address] = parsePool(d.attributes);
  }
  const refs = referencesByRwa(rows, entries.map((e) => e.rwaId), nowSec);
  return { asOf: nowSec, pools, refs: Object.fromEntries(refs) };
}

/** 組のキャッシュ。取得は fetcher に任せる（テストでは差し替える） */
export class SnapshotStore {
  private last: { snap: Snapshot; at: number } | null = null;
  private inflight: Promise<SnapshotResult> | null = null;

  constructor(
    private fetcher: (now: number) => Promise<Snapshot>,
    private ttlMs = SNAPSHOT_TTL_MS,
  ) {}

  get(now = Date.now()): Promise<SnapshotResult> {
    if (this.last && now - this.last.at < this.ttlMs) {
      return Promise.resolve({ snap: this.last.snap, fresh: true, reason: null });
    }
    this.inflight ??= this.refresh(now).finally(() => (this.inflight = null));
    return this.inflight;
  }

  private async refresh(now: number): Promise<SnapshotResult> {
    try {
      const snap = await this.fetcher(now);
      this.last = { snap, at: now };
      return { snap, fresh: true, reason: null };
    } catch (e) {
      if (!this.last) throw e;
      const reason = e instanceof BudgetExceeded ? "CoinGecko daily call limit reached" : "CoinGecko request failed";
      return { snap: this.last.snap, fresh: false, reason };
    }
  }
}

/** "as of HH:MM UTC" */
export function asOfLabel(asOfSec: number): string {
  return `as of ${new Date(asOfSec * 1000).toISOString().slice(11, 16)} UTC`;
}
