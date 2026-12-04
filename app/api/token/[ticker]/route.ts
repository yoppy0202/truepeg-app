import { NextResponse } from "next/server";
import { getTokenDetail } from "@/lib/detail";
import { errorResponse, knownTicker, limitRequest, TICKER_RE } from "@/lib/guard";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ ticker: string }> }) {
  const limited = limitRequest(req, "other");
  if (limited) return limited;
  try {
    const raw = (await ctx.params).ticker;
    const notTracked = () => NextResponse.json({ error: `${TICKER_RE.test(raw) ? raw : "That ticker"} is not tracked on TruePeg.` }, { status: 404 });
    const ticker = await knownTicker(raw);
    if (!ticker) return notTracked();
    const d = await getTokenDetail(ticker);
    if (!d) return notTracked();
    return NextResponse.json(d);
  } catch (e) {
    return errorResponse(e);
  }
}
