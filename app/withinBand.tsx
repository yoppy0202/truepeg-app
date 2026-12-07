import { pct, pctAbs } from "@/lib/format";
import { bandPosition } from "@/lib/withinBand";

/** Within band: 幅 132px の横棒。中央に参照価格の線、中央の 50% が信頼幅の帯、点が今の位置。
 *  位置が出せない行（Not comparable など）は破線の枠だけ。読み上げ用に role="img" と数値の aria-label を付ける。
 *  文言は呼ぶ側が訳して渡す（label・labelNone） */
export function WithinBand({ deviationBps, quoteDeviationBps = null, poolQuoteDeviationBps = null, bandBps, label, labelNone, hollow = false }: { deviationBps: number | null; quoteDeviationBps?: number | null; poolQuoteDeviationBps?: number | null; bandBps: number | null; label: string; labelNone: string; hollow?: boolean }) {
  const p = bandPosition(deviationBps, bandBps);
  if (p === null) return <span className="wb na" role="img" aria-label={labelNone} />;
  const pq = bandPosition(poolQuoteDeviationBps, bandBps);
  if (pq !== null) {
    // Pool quote（onchain）の行: プール価格 = 塗りの点、Pool quote = 二重丸、経路の見積もり = 中抜きの点（取れていれば）
    const rq = bandPosition(quoteDeviationBps, bandBps);
    return (
      <span className="wb" role="img" aria-label={label}>
        <span className="track" />
        <span className="zone" />
        <span className="mid" />
        {rq !== null && <span className="dot hollow" style={{ left: `${rq}%` }} />}
        <span className="dot" style={{ left: `${p}%` }} />
        <span className="dot ring" style={{ left: `${pq}%` }} />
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
