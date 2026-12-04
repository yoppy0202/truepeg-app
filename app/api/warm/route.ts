import { NextResponse } from "next/server";
import { buildBoard, snapshotStore } from "@/lib/board";
import { needsWarm } from "@/lib/warm";

export const dynamic = "force-dynamic";

/**
 * 温めておく用（外部の監視・cron から数分おきに叩く）。最後の組が 300 秒より古いときだけ、一覧と同じ経路で更新する。
 * 新しければ何も呼ばない。キーや URL は返さない。
 */
export async function GET() {
  const nowSec = Math.floor(Date.now() / 1000);
  if (!needsWarm(snapshotStore().lastAsOf(), nowSec)) return NextResponse.json({ refreshed: false });
  try {
    const b = await buildBoard();
    return NextResponse.json({ refreshed: true, stale: b.stale, asOf: new Date(b.asOf * 1000).toISOString() });
  } catch {
    return NextResponse.json({ refreshed: false, error: "refresh failed" }, { status: 502 });
  }
}
