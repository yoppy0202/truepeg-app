import { NextResponse } from "next/server";
import { parseSize, quoteSize } from "@/lib/check";

export const dynamic = "force-dynamic";

/** 見積もり 1 件（Jupiter）。画面が額ごとに順に呼ぶ。呼び出しは lib/jupiter.ts で直列・2.2 秒間隔・60 秒キャッシュ */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const ticker = q.get("token")?.trim() ?? "";
  const size = parseSize(q.get("side"), q.get("amount"));
  if (!ticker || !size) return NextResponse.json({ error: "token, side (sell|buy) and amount (1 to 10,000,000 USD) are required" }, { status: 400 });
  try {
    const out = await quoteSize(ticker, size.side, size.usd);
    if (!out) return NextResponse.json({ error: "unknown token" }, { status: 404 });
    return NextResponse.json(out);
  } catch (e) {
    const msg = e instanceof Error ? e.message.replace(/https?:\/\/\S+/g, "<url>") : "error";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
