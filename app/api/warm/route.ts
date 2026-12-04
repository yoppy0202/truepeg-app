import { NextResponse } from "next/server";
import { buildBoard, snapshotStore } from "@/lib/board";
import { limitRequest } from "@/lib/guard";
import { shouldWarm } from "@/lib/warm";

export const dynamic = "force-dynamic";

const g = globalThis as unknown as { __warmAttempt?: number };

/**
 * 温めておく用（外部の監視・cron から数分おきに叩く）。最後の組が 300 秒より古いときだけ、一覧と同じ経路で更新する。
 * 新しければ何も呼ばない。連打されても、更新は 300 秒に 1 回（失敗後は 60 秒に 1 回）まで。キーや URL は返さない。
 */
export async function GET(req: Request) {
  const limited = limitRequest(req, "other");
  if (limited) return limited;
  const now = Date.now();
  if (!shouldWarm(snapshotStore().lastAsOf(), now, g.__warmAttempt ?? null)) return NextResponse.json({ refreshed: false });
  g.__warmAttempt = now;
  try {
    const b = await buildBoard();
    return NextResponse.json({ refreshed: true, stale: b.stale, asOf: new Date(b.asOf * 1000).toISOString() });
  } catch {
    return NextResponse.json({ refreshed: false, error: "refresh failed" }, { status: 502 });
  }
}
