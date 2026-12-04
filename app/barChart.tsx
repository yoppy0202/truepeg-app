"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { indexAt, nextIndex } from "@/lib/chartNav";

/** 棒グラフの 1 段。frac は 0〜1（diverging のときは −1〜1。0 が中心線）。色・濃さは棒ごとに決める（テーマの変数で） */
export type BarPanel = {
  title: string;
  height: number;
  diverging?: boolean;
  ticks: { frac: number; label: string; dashed?: boolean }[];
  frac: (i: number) => number;
  fill: (i: number) => string;
  opacity?: (i: number) => number;
};

export type BarChartProps = {
  /** 横軸の点の数（1 本 = 1 時間） */
  length: number;
  panels: BarPanel[];
  ariaLabel: string;
  /** 何も選んでいないときに、グラフの上の 1 行に出す案内 */
  hint: string;
  /** 選んだ棒の値を 1 行にした文（時刻と、上下の段の値を同じ時刻で並べる） */
  describe: (i: number) => string;
  /** 横軸のラベル（出さない棒は null） */
  xLabel: (i: number) => string | null;
  table: { summary: string; head: string[]; rows: string[][] };
};

/** 横幅（viewBox の単位）。棒が少ないときは狭くして、スマホでも文字を読める大きさにする（36 本で 960） */
const widthFor = (length: number) => Math.min(960, Math.max(420, 68 + length * 26));
const PAD = { l: 56, r: 12, t: 12, b: 28 };
const GAP = 28;
const r2 = (v: number) => Math.round(v * 100) / 100; // サーバーとブラウザで同じ SVG にするため丸める

/** 時間ごとの棒グラフ。ホバー・タップ・キーボード（← →）で 1 本ずつ値を読める。値はグラフの上の固定の 1 行と、表（details）にも出す */
export function BarChart({ length, panels, ariaLabel, hint, describe, xLabel, table }: BarChartProps) {
  const [active, setActive] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const focused = useRef(false);
  const W = widthFor(length);
  const bw = r2((W - PAD.l - PAD.r) / Math.max(1, length));
  const x = (i: number) => r2(PAD.l + i * bw);

  // 段の縦の位置（上から順に積む）
  const tops: number[] = [];
  let y = PAD.t;
  for (const p of panels) {
    tops.push(y);
    y += p.height + GAP;
  }
  const H = y - GAP + PAD.b;

  const at = (clientX: number): number | null => {
    const el = svgRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return indexAt(clientX, rect.left, rect.width, W, PAD.l, bw, length);
  };
  const onPointer = (e: PointerEvent) => {
    const k = at(e.clientX);
    if (k !== null) setActive(k);
  };
  const onKey = (e: KeyboardEvent) => {
    const next = nextIndex(e.key, active, length);
    if (next !== null) {
      e.preventDefault();
      setActive(next);
    }
  };

  return (
    <div className="barchart">
      <p className="chart-value" role="status" aria-live="polite">
        {active === null || active >= length ? hint : describe(active)}
      </p>
      <div
        className="chart-scroll"
        tabIndex={0}
        role="group"
        aria-label={`${ariaLabel}. ${hint}`}
        onKeyDown={onKey}
        onFocus={() => {
          focused.current = true;
          setActive((a) => (a === null || a >= length ? 0 : a));
        }}
        onBlur={() => {
          focused.current = false;
        }}
        onPointerMove={onPointer}
        onPointerDown={onPointer}
        onPointerLeave={() => {
          if (!focused.current) setActive(null);
        }}
      >
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} width="100%" style={W < 900 ? { minWidth: 0, maxWidth: W * 1.25 } : undefined} aria-hidden="true">
          {active !== null && active < length && (
            <rect x={x(active)} y={PAD.t} width={bw} height={H - PAD.t - PAD.b + 4} fill="var(--line)" opacity={0.55} pointerEvents="none" />
          )}
          {panels.map((p, pi) => {
            const top = tops[pi];
            const base = p.diverging ? top + p.height / 2 : top + p.height;
            const unit = p.diverging ? p.height / 2 : p.height;
            const yy = (f: number) => r2(base - f * unit);
            return (
              <g key={pi}>
                {p.ticks.map((t) => (
                  <g key={t.label}>
                    <line x1={PAD.l} x2={W - PAD.r} y1={yy(t.frac)} y2={yy(t.frac)} stroke="var(--line)" strokeDasharray={t.dashed ? "3 3" : undefined} />
                    <text x={PAD.l - 6} y={yy(t.frac) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{t.label}</text>
                  </g>
                ))}
                {p.diverging && <line x1={PAD.l} x2={W - PAD.r} y1={base} y2={base} stroke="var(--line)" />}
                {Array.from({ length }, (_, i) => {
                  const f = p.frac(i);
                  const yTop = Math.min(yy(f), base);
                  const h = Math.max(Math.abs(yy(f) - base), f === 0 ? 0 : 1);
                  return <rect key={i} x={r2(x(i) + 1)} y={r2(yTop)} width={r2(Math.max(1, bw - 2))} height={r2(h)} fill={p.fill(i)} opacity={p.opacity ? p.opacity(i) : 1} />;
                })}
                <text x={PAD.l} y={top + 10} fontSize="11" fill="var(--muted)">{p.title}</text>
              </g>
            );
          })}
          {Array.from({ length }, (_, i) => {
            const l = xLabel(i);
            return l === null ? null : (
              <text key={i} x={r2(x(i) + bw / 2)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--muted)">{l}</text>
            );
          })}
        </svg>
      </div>
      <details className="chart-table">
        <summary>{table.summary}</summary>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>{table.head.map((h) => <th key={h} scope="col">{h}</th>)}</tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
