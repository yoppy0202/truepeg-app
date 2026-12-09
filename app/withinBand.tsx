import { pct, pctAbs } from "@/lib/format";
import { bandPosition } from "@/lib/withinBand";

/** Within band: 幅 132px の横棒。中央に参照価格の線、中央の 50% が信頼幅の帯（参照価格 ± 信頼幅）、太い線がこのプールで売る価格〜買う価格、小さな点が最後の約定（太い線が無い行は点だけ）。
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

export function WithinBand({ deviationBps, poolQuoteSides = null, bandBps, label, labelNone, hollow = false }: { deviationBps: number | null; poolQuoteSides?: Sides | null; bandBps: number | null; label: string; labelNone: string; hollow?: boolean }) {
  const p = bandPosition(deviationBps, bandBps);
  if (p === null) return <span className="wb na" role="img" aria-label={labelNone} />;
  const pq = span(poolQuoteSides, bandBps);
  if (pq !== null) {
    // 太い線 = このプールで売る価格〜買う価格（Pool quote。Pool quote が無い行は経路の見積もりの値。参照の線がその中にあれば、取引できる値段の間に参照がある）。
    // プール価格（最後の約定）= 小さな点。経路の見積もりの破線は描かない（詳細ページで文として読める）
    return (
      <span className="wb" role="img" aria-label={label}>
        <span className="track" />
        <span className="zone" />
        <span className="mid" />
        <span className="seg pq" style={{ left: `${pq.left}%`, width: `${pq.width}%` }} />
        <span className="dot small" style={{ left: `${p}%` }} />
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
