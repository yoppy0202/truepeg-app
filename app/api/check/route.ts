import { NextResponse } from "next/server";
import { getCheckBase } from "@/lib/check";
import { badRequest, errorResponse, knownTicker, limitRequest } from "@/lib/guard";

export const dynamic = "force-dynamic";

/** 取引前の確認の本体（Checks と判定）。Jupiter は呼ばない */
export async function GET(req: Request) {
  const limited = limitRequest(req, "other");
  if (limited) return limited;
  try {
    const ticker = await knownTicker(new URL(req.url).searchParams.get("token"));
    if (!ticker) return badRequest("unknown token");
    const base = await getCheckBase(ticker);
    if (!base) return badRequest("unknown token");
    return NextResponse.json(base);
  } catch (e) {
    return errorResponse(e);
  }
}
