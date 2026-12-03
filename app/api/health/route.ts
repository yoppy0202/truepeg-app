import { NextResponse } from "next/server";
import { snapshotStore } from "@/lib/board";
import { callsToday, dailyLimit } from "@/lib/coingecko";
import { healthReport } from "@/lib/health";
import { onchainCalls } from "@/lib/onchain";
import { rpcLastOkMs } from "@/lib/solana";

export const dynamic = "force-dynamic";

// プロセスが起動した時刻（このモジュールの最初の読み込み）
const g = globalThis as unknown as { __startedAt?: number };
const startedAt = (g.__startedAt ??= Date.now());

/** 死活と状態。CoinGecko も Solana も呼ばない（ホスティングのヘルスチェック・外部の監視から叩ける） */
export async function GET() {
  return NextResponse.json(
    healthReport({
      nowMs: Date.now(),
      startedAtMs: startedAt,
      snapshotAsOfSec: snapshotStore().lastAsOf(),
      callsToday: callsToday(),
      dailyLimit: dailyLimit(),
      rpcLastOkMs: rpcLastOkMs(),
      poolBalanceRpcCalls: onchainCalls(),
    }),
  );
}
