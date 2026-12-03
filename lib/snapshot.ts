// 同時刻の組: プール価格（multi）と先物の参照（19 銘柄）を 1 回の更新でまとめて取り、組のまま 120 秒キャッシュする。
// 片方だけ古い値で乖離を計算しない。取得に失敗した・上限に達したときは、最後に取れた組を「◯時◯分時点」つきで返す（値は作らない）。
import { lastTradeBucket, type Changes, type TradeBucket } from "./band";
import { BudgetExceeded, cgGet } from "./coingecko";
import { fetchDerivativeRows, referencesByRwa } from "./reference";
import type { Reference, UniverseEntry } from "./types";

export type PoolSnap = {
  price: number | null;
  reserve: number | null;
  /** 直近 1 時間の約定数（買い + 売り）。分からなければ null */
  tradesH1: number | null;
  vol24: number | null;
  /** 区間ごとの値動きの大きさ（bps・絶対値）。時間差の分に使う */
  changes: Changes;
  /** 最後の約定の区間 */
  lastTrade: TradeBucket;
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
const MULTI_MAX = 30;

const num = (x: unknown): number | null => {
  const n = typeof x === "string" || typeof x === "number" ? Number(x) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

type Tx = { buys?: number; sells?: number };
type MultiAttr = {
  address?: string;
  base_token_price_usd?: string | number | null;
  reserve_in_usd?: string | number | null;
  volume_usd?: { h24?: string | number | null };
  price_change_percentage?: Partial<Record<"m5" | "m15" | "m30" | "h1", string | number | null>>;
  transactions?: Partial<Record<"m5" | "m15" | "m30" | "h1", Tx>>;
};

/** 変化率（%、文字列）→ 大きさ（bps）。0 は有効な値。取れなければ null */
function absBps(x: unknown): number | null {
  const n = typeof x === "string" || typeof x === "number" ? Number(x) : NaN;
  return Number.isFinite(n) ? Math.abs(n) * 100 : null;
}

const count = (t: Tx | undefined): number | null => (t ? (t.buys ?? 0) + (t.sells ?? 0) : null);

export function parsePool(a: MultiAttr): PoolSnap {
  const pc = a.price_change_percentage;
  const tx = a.transactions;
  return {
    price: num(a.base_token_price_usd),
    reserve: num(a.reserve_in_usd),
    tradesH1: count(tx?.h1),
    vol24: num(a.volume_usd?.h24),
    changes: { m5: absBps(pc?.m5), m15: absBps(pc?.m15), m30: absBps(pc?.m30), h1: absBps(pc?.h1) },
    lastTrade: lastTradeBucket({ m5: count(tx?.m5), m15: count(tx?.m15), m30: count(tx?.m30), h1: count(tx?.h1) }),
  };
}

/** CoinGecko から組を 1 回取る。multi 1 回 + 先物 5 ページ前後 */
export async function fetchSnapshot(entries: UniverseEntry[], now = Date.now()): Promise<Snapshot> {
  const nowSec = Math.floor(now / 1000);
  const pools: Record<string, PoolSnap> = {};
  // multi は 1 回 30 アドレスまで
  for (let i = 0; i < entries.length; i += MULTI_MAX) {
    const multi = await cgGet<{ data?: { attributes?: MultiAttr }[] }>(
      `/onchain/networks/solana/pools/multi/${entries.slice(i, i + MULTI_MAX).map((e) => e.poolAddress).join(",")}`,
      {},
      0,
      false,
    );
    for (const d of multi.data.data ?? []) {
      if (d.attributes?.address) pools[d.attributes.address] = parsePool(d.attributes);
    }
  }
  const rows = await fetchDerivativeRows(entries.map((e) => e.rwaId));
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

  /** 最後に取れた組の時刻（unix 秒）。まだ無ければ null（/api/health 用。取得はしない） */
  lastAsOf(): number | null {
    return this.last ? this.last.snap.asOf : null;
  }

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
