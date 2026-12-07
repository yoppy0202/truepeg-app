import { NextResponse } from "next/server";
import { callsToday, dailyLimit } from "@/lib/coingecko";
import { jupiterStats } from "@/lib/jupiter";
import { refusedCounts } from "@/lib/limits";
import { onchainCalls } from "@/lib/onchain";
import { poolQuoteSummary } from "@/lib/poolQuote";
import { rpcStats } from "@/lib/solana";

export const dynamic = "force-dynamic";

/** CoinGecko の 1 日の呼び出し上限と、今日（UTC）の使用回数。CoinGecko は呼ばない。プール残高の RPC 呼び出し回数（この起動から）も返す */
export async function GET() {
  return NextResponse.json({ env: process.env.NODE_ENV, limit: dailyLimit(), today: callsToday(), poolBalanceRpcCalls: onchainCalls(), jupiter: jupiterStats(), poolQuote: poolQuoteSummary(), rpc: rpcStats(), refused: refusedCounts() });
}
