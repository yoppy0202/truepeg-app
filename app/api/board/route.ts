import { NextResponse } from "next/server";
import { buildBoard } from "@/lib/board";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await buildBoard());
  } catch (e) {
    // キーや URL をそのまま返さない
    const raw = e instanceof Error ? e.message.replace(/https?:\/\/\S+/g, "<url>") : "error";
    // 最後の組がまだ無いときの説明（値は作らない）
    const msg = /fetch failed|CoinGecko 5\d\d/.test(raw)
      ? "Could not reach CoinGecko, and there is no earlier snapshot yet. Try again in a minute."
      : /daily limit/.test(raw)
        ? "CoinGecko's daily call limit is reached, and there is no earlier snapshot yet."
        : raw;
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
