import { NextResponse } from "next/server";
import { parseSize, quoteSize } from "@/lib/check";
import { badRequest, errorResponse, knownTicker, limitRequest } from "@/lib/guard";

export const dynamic = "force-dynamic";

/** 見積もり 1 件（Jupiter）。画面が額ごとに順に呼ぶ。呼び出しは lib/jupiter.ts で直列・2.2 秒間隔・60 秒キャッシュ。IP ごと 6 回/分・全体の上限あり */
export async function GET(req: Request) {
  const limited = limitRequest(req, "quote");
  if (limited) return limited;
  const q = new URL(req.url).searchParams;
  const size = parseSize(q.get("side"), q.get("amount"));
  if (!size) return badRequest("side (sell|buy) and amount (1 to 1,000,000 USD) are required");
  try {
    const ticker = await knownTicker(q.get("token"));
    if (!ticker) return badRequest("unknown token");
    const out = await quoteSize(ticker, size.side, size.usd);
    if (!out) return badRequest("unknown token");
    return NextResponse.json(out);
  } catch (e) {
    return errorResponse(e);
  }
}
