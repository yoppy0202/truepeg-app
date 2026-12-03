import { NextResponse } from "next/server";
import { getFlow } from "@/lib/flow";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await getFlow());
  } catch (e) {
    const msg = e instanceof Error ? e.message.replace(/https?:\/\/\S+/g, "<url>") : "error";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
