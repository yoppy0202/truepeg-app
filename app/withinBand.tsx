import { pct, pctAbs } from "@/lib/format";
import { bandPosition } from "@/lib/withinBand";

/** Within band: 幅 132px の横棒。中央に参照価格の線、中央の 50% が信頼幅の帯、点が今の位置。
 *  位置が出せない行（Not comparable など）は破線の枠だけ。読み上げ用に role="img" と数値の aria-label を付ける。
 *  文言は呼ぶ側が訳して渡す（label・labelNone） */
export type Sides = { sellBps: number | null; buyBps: number | null };

/** Sell から Buy までの線分（売値〜買値の幅）。両端の位置が出せなければ null */
function span(s: Sides | null | undefined, bandBps: number | null) {
  const a = bandPosition(s?.sellBps, bandBps);
  const b = bandPosition(s?.buyBps, bandBps);
  if (a === null || b === null) return null;
  return { left: Math.min(a, b), width: Math.max(Math.abs(a - b), 1.5) };
}

export function WithinBand({ deviationBps, quoteDeviationBps = null, poolQuoteSides = null, routedSides = null, bandBps, label, labelNone, hollow = false }: { deviationBps: number | null; quoteDeviationBps?: number | null; poolQuoteSides?: Sides | null; routedSides?: Sides | null; bandBps: number | null; label: string; labelNone: string; hollow?: boolean }) {
  const p = bandPosition(deviationBps, bandBps);
  if (p === null) return <span className="wb na" role="img" aria-label={labelNone} />;
  const pq = span(poolQuoteSides, bandBps);
  if (pq !== null) {
    // Pool quote（onchain）の行（指示 26）: Pool quote = Sell〜Buy の太い線分（参照の線がその中にあれば、取引できる値段の間に参照がある）、
    // 経路の見積もり = Sell〜Buy の細い破線の線分（取れていれば）、プール価格（最後の約定）= 小さな点
    const rq = span(routedSides, bandBps);
    return (
      <span className="wb" role="img" aria-label={label}>
        <span className="track" />
        <span className="zone" />
        <span className="mid" />
        {rq !== null && <span className="seg routed" style={{ left: `${rq.left}%`, width: `${rq.width}%` }} />}
        <span className="seg pq" style={{ left: `${pq.left}%`, width: `${pq.width}%` }} />
        <span className="dot small" style={{ left: `${p}%` }} />
      </span>
    );
  }
  const q = bandPosition(quoteDeviationBps, bandBps);
  if (q !== null) {
    // Pool and quote differ: プール = 塗りの点、見積もり = 中抜きの点
    return (
      <span className="wb" role="img" aria-label={label}>
        <span className="track" />
        <span className="zone" />
        <span className="mid" />
        <span className="dot" style={{ left: `${p}%` }} />
        <span className="dot hollow" style={{ left: `${q}%` }} />
      </span>
    );
  }
  return (
    <span className="wb" role="img" aria-label={label}>
      <span className="track" />
      <span className="zone" />
      <span className="mid" />
      <span className={hollow ? "dot hollow" : "dot"} style={{ left: `${p}%` }} />
    </span>
  );
}

/** aria-label 用の数値（"+0.27%" と "0.52%"） */
export const bandAria = (deviationBps: number | null, bandBps: number | null) => ({ dev: pct(deviationBps), band: pctAbs(bandBps) });
