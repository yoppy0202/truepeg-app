// /api/health の中身。CoinGecko も Solana も呼ばない（メモリ上の記録を読むだけ）。キーや URL は出さない。

export type HealthInput = {
  nowMs: number;
  startedAtMs: number;
  /** 最後に取れた組の時刻（unix 秒）。まだ無ければ null */
  snapshotAsOfSec: number | null;
  callsToday: number;
  dailyLimit: number;
  /** RPC の最後の成功時刻（ミリ秒）。まだ無ければ null */
  rpcLastOkMs: number | null;
  poolBalanceRpcCalls: number;
  /** 先物（参照価格）の取得の状態。時刻はミリ秒 */
  deriv: { lastOkAt: number | null; consecutiveFailures: number; lastFailure: string | null; nextTryAt: number | null };
};

export type Health = {
  status: "ok";
  /** 起動時刻。callsToday・各回数はメモリ内なので、起動し直すと 0 に戻る */
  startedAt: string;
  uptimeSec: number;
  now: string;
  snapshot: { asOf: string; ageSec: number } | null;
  coingecko: { callsToday: number; dailyLimit: number };
  /** 先物（参照価格）: 最後の成功、連続の失敗回数、最後の失敗の種別（http 502・network・page limit など。値・URL は含まない）、次に取り直す時刻 */
  derivatives: { lastSuccessAt: string | null; consecutiveFailures: number; lastFailure: string | null; nextTryAt: string | null };
  solanaRpc: { lastSuccessAt: string | null; ageSec: number | null; poolBalanceCalls: number };
};

const iso = (ms: number) => new Date(ms).toISOString();

export function healthReport(i: HealthInput): Health {
  return {
    status: "ok",
    startedAt: iso(i.startedAtMs),
    uptimeSec: Math.max(0, Math.round((i.nowMs - i.startedAtMs) / 1000)),
    now: iso(i.nowMs),
    snapshot: i.snapshotAsOfSec === null ? null : { asOf: iso(i.snapshotAsOfSec * 1000), ageSec: Math.max(0, Math.round(i.nowMs / 1000 - i.snapshotAsOfSec)) },
    coingecko: { callsToday: i.callsToday, dailyLimit: i.dailyLimit },
    derivatives: {
      lastSuccessAt: i.deriv.lastOkAt === null ? null : iso(i.deriv.lastOkAt),
      consecutiveFailures: i.deriv.consecutiveFailures,
      lastFailure: i.deriv.lastFailure,
      nextTryAt: i.deriv.nextTryAt === null ? null : iso(i.deriv.nextTryAt),
    },
    solanaRpc: {
      lastSuccessAt: i.rpcLastOkMs === null ? null : iso(i.rpcLastOkMs),
      ageSec: i.rpcLastOkMs === null ? null : Math.max(0, Math.round((i.nowMs - i.rpcLastOkMs) / 1000)),
      poolBalanceCalls: i.poolBalanceRpcCalls,
    },
  };
}
