import { NextResponse } from "next/server";
import { snapshotStore } from "@/lib/board";
import { callsToday, dailyLimit } from "@/lib/coingecko";
import { bucketId, clientIdentity } from "@/lib/guard";
import { healthReport } from "@/lib/health";
import { onchainCalls } from "@/lib/onchain";
import { poolQuoteSummary } from "@/lib/poolQuote";
import { rpcLastOkMs } from "@/lib/solana";

export const dynamic = "force-dynamic";

// プロセスが起動した時刻（このモジュールの最初の読み込み）
const g = globalThis as unknown as { __startedAt?: number };
const startedAt = (g.__startedAt ??= Date.now());

/** 死活と状態。CoinGecko も Solana も呼ばない（ホスティングのヘルスチェック・外部の監視から叩ける） */
export async function GET(req: Request) {
  // client: この要求がどの枠に入るか。IP そのものは返さない（起動ごとの乱数でハッシュ化した先頭 6 文字と、取り方）
  const id = clientIdentity(req.headers);
  return NextResponse.json({
    ...healthReport({
      nowMs: Date.now(),
      startedAtMs: startedAt,
      snapshotAsOfSec: snapshotStore().lastAsOf(),
      callsToday: callsToday(),
      dailyLimit: dailyLimit(),
      rpcLastOkMs: rpcLastOkMs(),
      poolBalanceRpcCalls: onchainCalls(),
      deriv: snapshotStore().derivStatus(),
    }),
    poolQuote: poolQuoteSummary(),
    client: { bucket: bucketId(id.ip), method: id.method },
  });
}
