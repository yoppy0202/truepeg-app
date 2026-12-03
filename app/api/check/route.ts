import { NextResponse } from "next/server";
import { getCheckBase } from "@/lib/check";

export const dynamic = "force-dynamic";

/** 取引前の確認の本体（Checks と判定）。Jupiter は呼ばない */
export async function GET(req: Request) {
  const ticker = new URL(req.url).searchParams.get("token")?.trim() ?? "";
  if (!ticker) return NextResponse.json({ error: "token is required" }, { status: 400 });
  try {
    const base = await getCheckBase(ticker);
    if (!base) return NextResponse.json({ error: "unknown token" }, { status: 404 });
    return NextResponse.json(base);
  } catch (e) {
    const msg = e instanceof Error ? e.message.replace(/https?:\/\/\S+/g, "<url>") : "error";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
