import { NextResponse } from "next/server";
import { getFlow } from "@/lib/flow";
import { errorResponse, limitRequest } from "@/lib/guard";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const limited = limitRequest(req, "other");
  if (limited) return limited;
  try {
    return NextResponse.json(await getFlow());
  } catch (e) {
    return errorResponse(e);
  }
}
