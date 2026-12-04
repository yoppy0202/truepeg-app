import { NextResponse } from "next/server";
import { getTokenDetail } from "@/lib/detail";
import { badRequest, errorResponse, knownTicker, limitRequest } from "@/lib/guard";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ ticker: string }> }) {
  const limited = limitRequest(req, "other");
  if (limited) return limited;
  try {
    const ticker = await knownTicker((await ctx.params).ticker);
    if (!ticker) return badRequest("unknown ticker");
    const d = await getTokenDetail(ticker);
    if (!d) return badRequest("unknown ticker");
    return NextResponse.json(d);
  } catch (e) {
    return errorResponse(e);
  }
}
