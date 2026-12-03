import { NextResponse } from "next/server";
import { buildBoard } from "@/lib/board";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await buildBoard());
  } catch (e) {
    // キーや URL をそのまま返さない
    const msg = e instanceof Error ? e.message.replace(/https?:\/\/\S+/g, "<url>") : "error";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
