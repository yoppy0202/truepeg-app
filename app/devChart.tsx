"use client";

import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useT } from "@/app/i18n";
import { nextIndex } from "@/lib/chartNav";
import { RANGES, naSpans, nearest, runs, shadeSpans, windowOf, yMax, type RangeH } from "@/lib/devChart";
import { durationText, episodeItem, pointLabel, pointText } from "@/lib/episodeText";
import type { TokenHistory } from "@/lib/episodes";
import { hhmm, pct, pctAbs } from "@/lib/format";

const W = 420;
const H = 230;
const PAD = { l: 50, r: 10, t: 10, b: 24 };
const IW = W - PAD.l - PAD.r;
const IH = H - PAD.t - PAD.b;
const r1 = (v: number) => Math.round(v * 10) / 10; // サーバーとブラウザで同じ SVG にするため丸める

/** 乖離の動き（Deviation over time）。横軸 = 時刻（UTC）、縦軸 = 参照価格との差（%）。
 *  0 の線 = 参照価格、帯 = 信頼幅、線 = プール価格の差、縦の線分 = Pool quote の Sell〜Buy（計算した回だけ）、背景 = 範囲外の区間、斜線 = 比べられなかった時間。
 *  ホバー・タップ・← → で値を読める。値はグラフの上の固定の 1 行と、表（details）にも出す。色はテーマの変数 */
export function DevChart({ history }: { history: TokenHistory }) {
  const { t } = useT();
  const [range, setRange] = useState<RangeH>(6);
  const [active, setActive] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const focused = useRef(false);
  const { pts, t0, t1 } = useMemo(() => windowOf(history.points, range), [history.points, range]);
  const ym = useMemo(() => yMax(pts), [pts]);

  const span = Math.max(t1 - t0, 60);
  const x = (s: number) => r1(PAD.l + ((s - t0) / span) * IW);
  const y = (bps: number) => r1(PAD.t + IH / 2 - (bps / ym) * (IH / 2));

  if (pts.length === 0 || history.sinceSec === null) {
    return (
      <section className="devchart" aria-label={t("dev.title")}>
        <h3>{t("dev.title")}</h3>
        <p className="dim">{t("dev.empty")}</p>
      </section>
    );
  }

  const bandRuns = runs(pts, (p) => (p.s === "na" ? null : p.band));
  const devRuns = runs(pts, (p) => (p.s === "na" ? null : p.dev));
  const bandPath = bandRuns
    .filter((r) => r.length > 0)
    .map((r) => "M" + r.map((q) => `${x(q.t)} ${y(q.v)}`).join(" L") + " L" + [...r].reverse().map((q) => `${x(q.t)} ${y(-q.v)}`).join(" L") + " Z")
    .join(" ");
  const devPath = devRuns.map((r) => (r.length === 1 ? `M${x(r[0].t) - 1} ${y(r[0].v)} L${x(r[0].t) + 1} ${y(r[0].v)}` : "M" + r.map((q) => `${x(q.t)} ${y(q.v)}`).join(" L"))).join(" ");
  const shades = shadeSpans(history.episodes, t0, t1);
  const nas = naSpans(pts, t1);
  const ticks = [-ym, -ym / 2, 0, ym / 2, ym];
  const xTicks = Array.from({ length: 5 }, (_, i) => t0 + (span * i) / 4);

  const at = (clientX: number): number | null => {
    const el = svgRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const vx = ((clientX - rect.left) / rect.width) * W;
    return nearest(pts, t0 + ((vx - PAD.l) / IW) * span);
  };
  const onPointer = (e: PointerEvent) => {
    const k = at(e.clientX);
    if (k !== null) setActive(k);
  };
  const onKey = (e: KeyboardEvent) => {
    const next = nextIndex(e.key, active, pts.length);
    if (next !== null) {
      e.preventDefault();
      setActive(next);
    }
  };
  const a = active !== null && active < pts.length ? pts[active] : null;
  const recordSec = history.points[history.points.length - 1].t - history.sinceSec;

  return (
    <section className="devchart" aria-label={t("dev.title")}>
      <h3>{t("dev.title")}</h3>
      <p className="notes" data-testid="dev-records">{t("dev.records", { t: hhmm(history.sinceSec), d: durationText(t, recordSec) })}</p>
      <div className="seg" role="group" aria-label={t("dev.range")}>
        {RANGES.map((r) => (
          <button key={r} type="button" aria-pressed={range === r} onClick={() => { setRange(r); setActive(null); }}>{r}h</button>
        ))}
      </div>
      <p className="chart-value" role="status" aria-live="polite">{a ? pointText(t, a, history.episodes) : t("dev.hint")}</p>
      <div
        className="chart-scroll"
        tabIndex={0}
        role="group"
        aria-label={`${t("dev.aria")}. ${t("dev.hint")}`}
        onKeyDown={onKey}
        onFocus={() => {
          focused.current = true;
          setActive((v) => (v === null || v >= pts.length ? pts.length - 1 : v));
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
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} width="100%" style={{ minWidth: 0, maxWidth: W * 1.6 }} aria-hidden="true" data-testid="dev-chart">
          <defs>
            <pattern id="dev-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="6" stroke="var(--muted)" strokeWidth="1.5" opacity="0.45" />
            </pattern>
          </defs>
          {shades.map((s, i) => (
            <rect key={`s${i}`} x={x(s.a)} y={PAD.t} width={Math.max(2, r1(x(s.b) - x(s.a)))} height={IH} fill={s.dir > 0 ? "var(--warn)" : "var(--disc)"} opacity={s.sustained ? 0.22 : 0.1} />
          ))}
          {nas.map(([p, q], i) => (
            <rect key={`n${i}`} x={x(p)} y={PAD.t} width={Math.max(2, r1(x(q) - x(p)))} height={IH} fill="url(#dev-hatch)" />
          ))}
          {ticks.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeDasharray={v === 0 ? undefined : "3 3"} strokeWidth={v === 0 ? 1.5 : 1} />
              <text x={PAD.l - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{v === 0 ? "0" : pct(v).replace(".00%", "%")}</text>
            </g>
          ))}
          <path d={bandPath} fill="var(--ok)" opacity="0.22" />
          {pts.map((p, i) =>
            p.sell !== null && p.buy !== null ? <line key={`q${i}`} x1={x(p.t)} x2={x(p.t)} y1={y(p.sell)} y2={y(p.buy)} stroke="var(--fg)" strokeWidth="2.5" strokeLinecap="round" opacity="0.75" /> : null,
          )}
          <path d={devPath} fill="none" stroke="var(--fg)" strokeWidth="1.5" strokeLinejoin="round" />
          {xTicks.map((s, i) => (
            <text key={i} x={x(s)} y={H - 7} textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"} fontSize="11" fill="var(--muted)">{hhmm(s)}</text>
          ))}
          <text x={PAD.l} y={PAD.t + 9} fontSize="11" fill="var(--muted)">{t("dev.axis")}</text>
          {a && (
            <g pointerEvents="none">
              <line x1={x(a.t)} x2={x(a.t)} y1={PAD.t} y2={PAD.t + IH} stroke="var(--fg)" strokeWidth="1" opacity="0.5" />
              {a.dev !== null && <circle cx={x(a.t)} cy={y(a.dev)} r="3.5" fill="var(--bg)" stroke="var(--fg)" strokeWidth="1.5" />}
            </g>
          )}
        </svg>
      </div>
      <ul className="legend" aria-hidden="true">
        <li><i className="sw zero" />{t("dev.legend.ref")}</li>
        <li><i className="sw band" />{t("dev.legend.band")}</li>
        <li><i className="sw line" />{t("dev.legend.pool")}</li>
        <li><i className="sw pq" />{t("dev.legend.pq")}</li>
        <li><i className="sw prem" />{t("dev.legend.prem")}</li>
        <li><i className="sw disc" />{t("dev.legend.disc")}</li>
        <li><i className="sw na" />{t("dev.legend.na")}</li>
      </ul>
      <details className="chart-table">
        <summary>{t("dev.table")}</summary>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {(["dev.col.time", "dev.col.state", "dev.col.pool", "dev.col.band", "dev.col.sell", "dev.col.buy"] as const).map((k) => <th key={k} scope="col">{t(k)}</th>)}
              </tr>
            </thead>
            <tbody>
              {pts.map((p) => (
                <tr key={p.t}>
                  <td>{hhmm(p.t)}</td>
                  <td>{pointLabel(t, p, history.episodes)}{p.s === "na" && p.why ? ` (${p.why})` : ""}</td>
                  <td>{p.dev === null ? "—" : pct(p.dev)}</td>
                  <td>{p.band === null ? "—" : pctAbs(p.band)}</td>
                  <td>{p.sell === null ? "—" : pct(p.sell)}</td>
                  <td>{p.buy === null ? "—" : pct(p.buy)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <h4>{t("dev.ep.title")}</h4>
      {history.episodes.length === 0 ? (
        <p className="dim">{t("dev.ep.none")}</p>
      ) : (
        <ul className="episodes" data-testid="episodes">
          {history.episodes.slice(0, 10).map((e) => (
            <li key={`${e.startSec}-${e.dir}`}>{episodeItem(t, e)}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
