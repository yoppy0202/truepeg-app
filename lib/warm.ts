// /api/warm の判断。外部から数分おきに叩かれて、組が古いときだけ更新する（誰も見ていない間の消費を抑える）。
import { WARM_STALE_SEC } from "./params";

/** 更新するか。組がまだ無い、または最後の組から WARM_STALE_SEC（300 秒）以上たっていれば true */
export function needsWarm(snapshotAsOfSec: number | null, nowSec: number): boolean {
  return snapshotAsOfSec === null || nowSec - snapshotAsOfSec >= WARM_STALE_SEC;
}
