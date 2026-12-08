// 詳細ページのグラフ「Deviation over time」の計算（画面を持たない純粋な関数）。
import type { Episode, HistPoint } from "./episodes";

export type RangeH = 2 | 6 | 24;
export const RANGES: readonly RangeH[] = [2, 6, 24];
/** この間隔より空いた 2 点は線をつなげない（取得の欠け・再起動・プールの切り替わり） */
export const GAP_SEC = 15 * 60;

/** 表示する点: 最新の点から range 時間さかのぼった範囲（記録がある範囲だけ）。最新が基準なので、記録が止まっていても最後の姿を出す */
export function windowOf(points: readonly HistPoint[], rangeH: RangeH): { pts: HistPoint[]; t0: number; t1: number } {
  if (points.length === 0) return { pts: [], t0: 0, t1: 0 };
  const t1 = points[points.length - 1].t;
  const from = t1 - rangeH * 3600;
  const pts = points.filter((p) => p.t >= from);
  return { pts, t0: pts[0].t, t1 };
}

const NICE = [25, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
/** 縦軸の上限（bps、±）。値・信頼幅・Sell・Buy のどれも収まる、切りのよい値 */
export function yMax(pts: readonly HistPoint[]): number {
  let m = 0;
  for (const p of pts) {
    for (const v of [p.dev, p.band, p.sell, p.buy]) if (v !== null && Number.isFinite(v)) m = Math.max(m, Math.abs(v));
  }
  return NICE.find((n) => n >= m * 1.05) ?? Math.ceil(m / 1000) * 1000;
}

/** 位置 t（unix 秒）にいちばん近い点の番号。点が無ければ null */
export function nearest(pts: readonly HistPoint[], t: number): number | null {
  if (pts.length === 0) return null;
  let best = 0;
  for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i].t - t) < Math.abs(pts[best].t - t)) best = i;
  return best;
}

/** 線を、GAP_SEC より空いたところと、値が無い点（比べられなかった回）で切る。切れた部分ごとの点の並び */
export function runs(pts: readonly HistPoint[], pick: (p: HistPoint) => number | null): { t: number; v: number }[][] {
  const out: { t: number; v: number }[][] = [];
  let cur: { t: number; v: number }[] = [];
  let prev: HistPoint | null = null;
  for (const p of pts) {
    const v = pick(p);
    if (v === null || (prev && p.t - prev.t > GAP_SEC)) {
      if (cur.length) out.push(cur);
      cur = [];
    }
    if (v !== null) cur.push({ t: p.t, v });
    prev = p;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** 比べられなかった時間（斜線）: na の点から次の点まで（最後の点は GAP_SEC を上限に、記録の終わりまで）。[始め, 終わり] */
export function naSpans(pts: readonly HistPoint[], t1: number): [number, number][] {
  const out: [number, number][] = [];
  pts.forEach((p, i) => {
    if (p.s !== "na") return;
    const next = pts[i + 1]?.t ?? t1;
    const end = Math.min(next, p.t + GAP_SEC);
    if (end > p.t) out.push([p.t, end]);
  });
  return out;
}

/** 範囲外の区間を、表示する時間の範囲に切って返す（背景の薄い色）。10 分に届いたか、向き */
export function shadeSpans(episodes: readonly Episode[], t0: number, t1: number): { a: number; b: number; dir: 1 | -1; sustained: boolean }[] {
  return episodes
    .map((e) => ({ a: Math.max(e.startSec, t0), b: Math.min(e.endSec ?? t1, t1), dir: e.dir, sustained: e.sustained }))
    .filter((s) => s.b > s.a || (s.b === s.a && s.a >= t0 && s.a <= t1))
    .map((s) => (s.b === s.a ? { ...s, b: Math.min(s.a + 120, t1) } : s));
}
