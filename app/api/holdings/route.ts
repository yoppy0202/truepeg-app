import { NextResponse } from "next/server";
import { badRequest, errorResponse, limitRequest } from "@/lib/guard";
import { isValidAddress } from "@/lib/holdings";
import { getHoldings } from "@/lib/holdingsService";

export const dynamic = "force-dynamic";

/**
 * アドレスの照会。アドレスを URL に入れない（アクセスログに残るため）ので POST の本文で受ける。
 * 1 回の読み取りに使うだけで、保存・キャッシュ・ログ出力はしない。IP ごと 6 回/分・RPC は全体の上限あり
 */
export async function POST(req: Request) {
  const limited = limitRequest(req, "address");
  if (limited) return limited;
  let body: { address?: unknown; quotes?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    return badRequest("invalid address");
  }
  const address = typeof body.address === "string" ? body.address.trim() : "";
  if (!isValidAddress(address)) return badRequest("invalid address");
  try {
    // quotes: false = 一覧だけ（Jupiter を呼ばない）。Check a trade は保有を並べるだけなので、見積もりは取らない
    return NextResponse.json(await getHoldings(address, body.quotes !== false));
  } catch (e) {
    return errorResponse(e);
  }
}
