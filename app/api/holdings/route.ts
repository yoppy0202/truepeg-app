import { NextResponse } from "next/server";
import { isValidAddress } from "@/lib/holdings";
import { getHoldings } from "@/lib/holdingsService";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const address = new URL(req.url).searchParams.get("address")?.trim() ?? "";
  if (!isValidAddress(address)) return NextResponse.json({ error: "invalid address" }, { status: 400 });
  try {
    return NextResponse.json(await getHoldings(address));
  } catch (e) {
    const msg = e instanceof Error ? e.message.replace(/https?:\/\/\S+/g, "<url>") : "error";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
