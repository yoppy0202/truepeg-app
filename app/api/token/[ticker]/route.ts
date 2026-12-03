import { NextResponse } from "next/server";
import { getTokenDetail } from "@/lib/detail";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await ctx.params;
  try {
    const d = await getTokenDetail(ticker);
    if (!d) return NextResponse.json({ error: "unknown ticker" }, { status: 404 });
    return NextResponse.json(d);
  } catch (e) {
    const msg = e instanceof Error ? e.message.replace(/https?:\/\/\S+/g, "<url>") : "error";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
