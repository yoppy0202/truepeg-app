import { NextResponse } from "next/server";
import { callsToday, dailyLimit } from "@/lib/coingecko";

export const dynamic = "force-dynamic";

/** CoinGecko の 1 日の呼び出し上限と、今日（UTC）の使用回数。CoinGecko は呼ばない */
export async function GET() {
  return NextResponse.json({ env: process.env.NODE_ENV, limit: dailyLimit(), today: callsToday() });
}
