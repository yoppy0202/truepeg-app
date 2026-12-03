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
};

export type Health = {
  status: "ok";
  uptimeSec: number;
  now: string;
  snapshot: { asOf: string; ageSec: number } | null;
  coingecko: { callsToday: number; dailyLimit: number };
  solanaRpc: { lastSuccessAt: string | null; ageSec: number | null; poolBalanceCalls: number };
};

const iso = (ms: number) => new Date(ms).toISOString();

export function healthReport(i: HealthInput): Health {
  return {
    status: "ok",
    uptimeSec: Math.max(0, Math.round((i.nowMs - i.startedAtMs) / 1000)),
    now: iso(i.nowMs),
    snapshot: i.snapshotAsOfSec === null ? null : { asOf: iso(i.snapshotAsOfSec * 1000), ageSec: Math.max(0, Math.round(i.nowMs / 1000 - i.snapshotAsOfSec)) },
    coingecko: { callsToday: i.callsToday, dailyLimit: i.dailyLimit },
    solanaRpc: {
      lastSuccessAt: i.rpcLastOkMs === null ? null : iso(i.rpcLastOkMs),
      ageSec: i.rpcLastOkMs === null ? null : Math.max(0, Math.round((i.nowMs - i.rpcLastOkMs) / 1000)),
      poolBalanceCalls: i.poolBalanceRpcCalls,
    },
  };
}
