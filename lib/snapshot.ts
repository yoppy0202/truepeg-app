// 同時刻の組: プール価格（multi）と先物の参照（19 銘柄）を 1 回の更新でまとめて取り、組のまま 120 秒キャッシュする。
// 片方だけ古い値で乖離を計算しない。取得に失敗した・上限に達したときは、最後に取れた組を「◯時◯分時点」つきで返す（値は作らない）。
import { lastTradeBucket, type Changes, type TradeBucket } from "./band";
import { BudgetExceeded, callsToday, cgGet } from "./coingecko";
import { REF_TOP_N } from "./params";
import { fetchDerivativeRows, referencesByRwa } from "./reference";
import type { DerivativeRow } from "./reference";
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
  /** 参照の状態。ok = 通常、partial = 取れた分だけ（足りない銘柄は null）、unavailable = 先物が取れず全銘柄 null。省略は ok */
  refsState?: "ok" | "partial" | "unavailable";
  /** 参照が通常でないときの原因の種別（値・URL を含まない）。通常は null */
  refsProblem?: string | null;
};

export type SnapshotResult = {
  snap: Snapshot;
  /** false = 今回の取得に失敗（上限・通信エラー）して、前回の組を返している */
  fresh: boolean;
  reason: string | null;
};

export const SNAPSHOT_TTL_MS = 120_000;
/** 1 回の更新で使う CoinGecko の呼び出し（再試行を含む）の上限。超えたらその更新は打ち切る */
export const REFRESH_CALL_CAP = 25;
/** 先物の取得に失敗したときの、次の取り直しまでの間隔（1 分 → 2 分 → 5 分 → 15 分。成功で戻す） */
export const BACKOFF_MS = [60_000, 120_000, 300_000, 900_000];

export class RefreshCap extends Error {}

/** 先物の取得の失敗を、値・URL を含まない種別にする */
export function classifyDerivFailure(e: unknown): string {
  if (e instanceof BudgetExceeded) return "daily limit";
  if (e instanceof RefreshCap) return "call cap";
  const m = e instanceof Error ? e.message : "";
  const http = /^CoinGecko ([0-9]{3})(?![0-9])/.exec(m);
  if (http) return `http ${http[1]}`;
  if (/unreachable/.test(m)) return "network";
  return "error";
}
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

export type FetchOpts = {
  /** true のとき先物を取りに行かない（取り直しの間引き中）。参照は全銘柄 null */
  skipDerivatives?: boolean;
  /** 1 回の更新の呼び出し上限（既定 REFRESH_CALL_CAP）。数えるのは cgGet の実際の呼び出し（再試行を含む） */
  maxCalls?: number;
  /** テスト用: 呼び出し回数の読み取り */
  calls?: () => number;
};

/** CoinGecko から組を 1 回取る。multi 2 回 + 先物 8 ページ前後。
 *  先物の失敗は組の失敗にしない（プールの価格・流動性は先物と無関係）: 参照を全銘柄 null にして refsState = unavailable で返す */
export async function fetchSnapshot(entries: UniverseEntry[], now = Date.now(), opts: FetchOpts = {}): Promise<Snapshot> {
  const nowSec = Math.floor(now / 1000);
  const pools: Record<string, PoolSnap> = {};
  const calls = opts.calls ?? callsToday;
  const start = calls();
  const cap = opts.maxCalls ?? REFRESH_CALL_CAP;
  const checkCap = () => {
    if (calls() - start >= cap) throw new RefreshCap(`refresh call cap ${cap}`);
  };
  // multi は 1 回 30 アドレスまで
  for (let i = 0; i < entries.length; i += MULTI_MAX) {
    checkCap();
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
  const ids = entries.map((e) => e.rwaId);
  const none = (problem: string): Snapshot => ({ asOf: nowSec, pools, refs: Object.fromEntries(ids.map((id) => [id, null])), refsState: "unavailable", refsProblem: problem });
  if (opts.skipDerivatives) return none("backing off");
  try {
    const d = await fetchDerivativeRows(ids, async (n) => {
      checkCap();
      const r = await cgGet<unknown>("/derivatives", { rwa_ids: ids.join(","), contract_type: "perpetual", per_page: 250, order: "volume_desc", page: n }, 0, false);
      return Array.isArray(r.data) ? (r.data as DerivativeRow[]) : [];
    });
    // 絞り込みが効かない・終わらないときは、要求した銘柄の行だけで、行が十分ある銘柄にだけ参照を作る（足りない銘柄は null = Not comparable）
    const partial = d.problem === "filter ignored" || d.problem === "page limit";
    const refs = referencesByRwa(d.rows, ids, nowSec, partial ? REF_TOP_N : 1);
    return { asOf: nowSec, pools, refs: Object.fromEntries(refs), refsState: partial ? "partial" : "ok", refsProblem: partial ? d.problem : null };
  } catch (e) {
    return none(classifyDerivFailure(e));
  }
}

/** 先物の取得の状態（/api/health 用。値・URL は含まない） */
export type DerivStatus = { lastOkAt: number | null; consecutiveFailures: number; lastFailure: string | null; nextTryAt: number | null };

/** 組のキャッシュ。取得は fetcher に任せる（テストでは差し替える） */
export class SnapshotStore {
  private last: { snap: Snapshot; at: number } | null = null;
  private inflight: Promise<SnapshotResult> | null = null;
  private deriv: DerivStatus = { lastOkAt: null, consecutiveFailures: 0, lastFailure: null, nextTryAt: null };

  constructor(
    private fetcher: (now: number, opts?: FetchOpts) => Promise<Snapshot>,
    private ttlMs = SNAPSHOT_TTL_MS,
  ) {}

  /** 最後に取れた組の時刻（unix 秒）。まだ無ければ null（/api/health 用。取得はしない） */
  lastAsOf(): number | null {
    return this.last ? this.last.snap.asOf : null;
  }

  /** 先物の取得の状態（最後の成功時刻・連続の失敗回数・最後の失敗の種別・次に取り直す時刻。ミリ秒） */
  derivStatus(): DerivStatus {
    return { ...this.deriv };
  }

  get(now = Date.now()): Promise<SnapshotResult> {
    if (this.last && now - this.last.at < this.ttlMs) {
      return Promise.resolve({ snap: this.last.snap, fresh: true, reason: null });
    }
    this.inflight ??= this.refresh(now).finally(() => (this.inflight = null));
    return this.inflight;
  }

  private async refresh(now: number): Promise<SnapshotResult> {
    const backingOff = this.deriv.nextTryAt !== null && now < this.deriv.nextTryAt;
    const prev = this.last;
    const prevHasRefs = !!prev && (prev.snap.refsState ?? "ok") !== "unavailable";
    // 取り直しの間引き中: 参照つきの前回の組があれば、呼び出しをせずそれを stale で返す
    if (backingOff && prev && prevHasRefs) {
      return { snap: prev.snap, fresh: false, reason: "reference prices are failing to refresh" };
    }
    try {
      const snap = await this.fetcher(now, { skipDerivatives: backingOff });
      const state = snap.refsState ?? "ok";
      if (state === "ok") {
        this.deriv = { lastOkAt: now, consecutiveFailures: 0, lastFailure: null, nextTryAt: null };
      } else if (!backingOff) {
        // 実際に取りに行って失敗した（間引き中の「取りに行かない」は数えない）
        const n = this.deriv.consecutiveFailures + 1;
        this.deriv = { ...this.deriv, consecutiveFailures: n, lastFailure: snap.refsProblem ?? "error", nextTryAt: now + BACKOFF_MS[Math.min(n, BACKOFF_MS.length) - 1] };
        // 先物が取れなかったとき、参照つきの前回の組があればそちらを stale で返す（時刻のそろった組を保つ）
        if (state === "unavailable" && prev && prevHasRefs) {
          return { snap: prev.snap, fresh: false, reason: "reference prices could not be refreshed" };
        }
      }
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
