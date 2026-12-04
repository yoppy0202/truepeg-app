// /api/warm の判断。外部から数分おきに叩かれて、組が古いときだけ更新する（誰も見ていない間の消費を抑える）。
// 誰が叩いても害が無いこと: 組が 300 秒より新しければ何も呼ばない。更新に失敗した直後（組が古いまま）に連打されても、60 秒は再試行しない。
import { WARM_STALE_SEC } from "./params";

/** 更新に失敗したあと、次に試すまでの待ち（ミリ秒） */
export const WARM_RETRY_MS = 60_000;

/** 更新するか。組がまだ無い、または最後の組から WARM_STALE_SEC（300 秒）以上たっていれば true */
export function needsWarm(snapshotAsOfSec: number | null, nowSec: number): boolean {
  return snapshotAsOfSec === null || nowSec - snapshotAsOfSec >= WARM_STALE_SEC;
}

/** 更新を試すか: 古い、かつ直近の試行から WARM_RETRY_MS 以上たっている */
export function shouldWarm(snapshotAsOfSec: number | null, nowMs: number, lastAttemptMs: number | null): boolean {
  if (!needsWarm(snapshotAsOfSec, Math.floor(nowMs / 1000))) return false;
  return lastAttemptMs === null || nowMs - lastAttemptMs >= WARM_RETRY_MS;
}
