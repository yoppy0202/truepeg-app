import { NextResponse } from "next/server";
import { buildBoard } from "@/lib/board";
import { errorResponse, limitRequest } from "@/lib/guard";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const limited = limitRequest(req, "other");
  if (limited) return limited;
  try {
    return NextResponse.json(await buildBoard());
  } catch (e) {
    // キーや URL をそのまま返さない（最後の組がまだ無いときの説明は errorResponse の文言）
    return errorResponse(e);
  }
}
