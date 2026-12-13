"use client";

import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useT } from "@/app/i18n";
import { useWidth } from "@/app/useWidth";
import { nextIndex } from "@/lib/chartNav";
import { RANGES, naSpans, nearest, runs, windowOf, type RangeH } from "@/lib/devChart";
import { durationText, episodeItem, pointLabel, pointText } from "@/lib/episodeText";
import type { TokenHistory } from "@/lib/episodes";
import { hhmm, pct, pctAbs } from "@/lib/format";
import { SHORT_RECORD_SEC, axisPct, chartSummary, episodesWithNow, hasPoolQuote, quoteSegments, shadeLabel, shadeSustained, endLayout, spreadLabels, withNow, yRange, type NowObs } from "@/lib/readable";

const H_FULL = 260;
const H_SHORT = 150; // 記録が 30 分未満のときは縦に間延びしないよう低くする
const PAD0 = { l: 46, t: 24, b: 28 };
const CHAR = 6.6; // 12px の文字 1 つの幅のおおよそ（区間の文字が入るかの判定用）
const r1 = (v: number) => Math.round(v * 10) / 10; // サーバーとブラウザで同じ SVG にするため丸める
const halo = { stroke: "var(--bg)", strokeWidth: 4, paintOrder: "stroke" } as const;

/** 乖離の動き（Deviation over time）。横軸 = 時刻（UTC）、縦軸 = 参照との差（%。±1% に固定、外に出るときだけ広げる）。
 *  0 の線 = 参照価格、緑の帯 = 範囲内（信頼幅）、灰色の帯 = Pool quote の Buy（上端・実線）〜 Sell（下端・点線）、
 *  背景の色 = 10 分以上続いた Premium / Discount の区間だけ、斜線 = 比べられなかった時間。短い逸脱・Watching は塗らない。
 *  ホバー・タップ・← → で値を読める。値はグラフの上の固定の 1 行と、表（details）にも出す。色はテーマの変数 */
export function DevChart({ history, now = null }: { history: TokenHistory; now?: NowObs | null }) {
  const { t } = useT();
  const [range, setRange] = useState<RangeH>(6);
  const [active, setActive] = useState<number | null>(null);
  const root = useRef<HTMLElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const focused = useRef(false);
  const box = useRef<HTMLDivElement | null>(null); // カードの内側の幅を測る（カードの余白のぶん、外側の幅より狭い）
  const W = Math.max(useWidth(box, 420), 280);
  // 最新の点は、上の表と同じ観測（参照の時刻に引き戻した Sell_ref・Buy_ref）にする。表のほうが新しければ、その観測を最新の点として足す
  const points = useMemo(() => withNow(history.points, now), [history.points, now]);
  const episodes = useMemo(() => episodesWithNow(history.episodes, now?.devBps ?? null), [history.episodes, now]);
  const { pts, t0, t1 } = useMemo(() => windowOf(points, range), [points, range]);
  const recordSec0 = history.sinceSec === null || points.length === 0 ? 0 : points[points.length - 1].t - history.sinceSec;
  const H = recordSec0 < SHORT_RECORD_SEC ? H_SHORT : H_FULL;
  const Rb = useMemo(() => yRange(pts), [pts]);

  // 線の右端の直接ラベル: 最新の Pool quote の Buy・Sell（無いプールはプール価格）。右の余白は、いちばん長いラベルが入る幅を取る。幅が狭いときは図の下の 1 行に出す
  const withQuote = hasPoolQuote(pts);
  const segs = quoteSegments(pts);
  const lastQ = segs.length ? segs[segs.length - 1][segs[segs.length - 1].length - 1] : null;
  const lastDev = [...pts].reverse().find((p) => p.s !== "na" && p.dev !== null) ?? null;
  const ends: { text: string; v: number }[] = withQuote && lastQ
    ? [
        { text: t("chart.end.buy", { v: pct(lastQ.buy) }), v: lastQ.buy },
        { text: t("chart.end.sell", { v: pct(lastQ.sell) }), v: lastQ.sell },
      ]
    : lastDev && lastDev.dev !== null
      ? [{ text: t("chart.end.pool", { v: pct(lastDev.dev) }), v: lastDev.dev }]
      : [];
  const endLay = endLayout(ends.map((e) => e.text), W);
  const PAD = { ...PAD0, r: endLay.padR };
  const IW = W - PAD.l - PAD.r;
  const IH = H - PAD.t - PAD.b;
  const span = Math.max(t1 - t0, 60);
  const x = (s: number) => r1(PAD.l + ((s - t0) / span) * IW);
  const y = (bps: number) => r1(PAD.t + IH / 2 - (bps / Rb) * (IH / 2));

  if (pts.length === 0 || history.sinceSec === null) {
    return (
      <section ref={root} className="card devchart" aria-label={t("dev.title")}>
        <div ref={box} className="w-probe" aria-hidden="true" />
        <div className="card-head"><h2>{t("dev.title")}</h2></div>
        <p className="dim">{t("dev.empty")}</p>
      </section>
    );
  }

  const bandRuns = runs(pts, (p) => (p.s === "na" ? null : p.band));
  const bandPath = bandRuns
    .map((r) => "M" + r.map((q) => `${x(q.t)} ${y(q.v)}`).join(" L") + " L" + [...r].reverse().map((q) => `${x(q.t)} ${y(-q.v)}`).join(" L") + " Z")
    .join(" ");
  // プール価格（同じ時刻、参照との差）の線は常に描く（範囲内の銘柄でも途切れない）。Pool quote を計算した回は、売り〜買いの幅を薄い塗りで重ねる（線は引かない）
  const devPath = runs(pts, (p) => (p.s === "na" ? null : p.dev))
    .map((r) => (r.length === 1 ? `M${x(r[0].t) - 1} ${y(r[0].v)} L${x(r[0].t) + 1} ${y(r[0].v)}` : "M" + r.map((q) => `${x(q.t)} ${y(q.v)}`).join(" L")))
    .join(" ");
  const bandEdges = bandRuns.flatMap((r) => [
    "M" + r.map((q) => `${x(q.t)} ${y(q.v)}`).join(" L"),
    "M" + r.map((q) => `${x(q.t)} ${y(-q.v)}`).join(" L"),
  ]);
  const shades = shadeSustained(episodes, t0, t1);
  const nas = naSpans(pts, t1);
  const ticks = [-Rb, -Rb / 2, 0, Rb / 2, Rb];
  const xMid = t0 + span / 2;
  const bandNow = [...pts].reverse().find((p) => p.s !== "na" && p.band !== null)?.band ?? null;

  const endYs = spreadLabels(ends.map((e) => y(e.v)), 15);
  // 右端の最新の点: プール価格の線の最後の点
  const lastRun = runs(pts, (p) => (p.s === "na" ? null : p.dev)).at(-1);
  const endPt = lastRun ? lastRun[lastRun.length - 1] : null;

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
  const recordSec = recordSec0;
  // いま範囲外か: 最新の点が範囲外なら、続いている区間の時間（区間が無い回の 1 点だけなら 0）
  const latest = points[points.length - 1];
  const nowOut = latest && latest.s === "out" ? { durationSec: episodes.find((e) => e.ongoing && e.dir === latest.dir)?.durationSec ?? 0 } : null;
  const long = episodes.filter((e) => e.sustained);
  const brief = episodes.filter((e) => !e.sustained);

  return (
    <section ref={root} className="card devchart" aria-label={t("dev.title")}>
      <div ref={box} className="w-probe" aria-hidden="true" />
      <div className="card-head">
        <h2>{t("dev.title")}</h2>
        <div className="seg" role="group" aria-label={t("dev.range")}>
          {RANGES.map((r) => (
            <button key={r} type="button" aria-pressed={range === r} onClick={() => { setRange(r); setActive(null); }}>{r}h</button>
          ))}
        </div>
      </div>
      <p className="chart-summary" data-testid="chart-summary">{chartSummary(t, range, episodes, t0, t1, { recordSec, comparable: pts.some((p) => p.s !== "na"), nowOut })}</p>
      <p className="chart-value" role="status" aria-live="polite">{a ? pointText(t, a, episodes) : t("dev.hint")}</p>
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
        <svg ref={svgRef} className="chart-svg" viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ minWidth: 0 }} aria-hidden="true" data-testid="dev-chart">
          <defs>
            <pattern id="dev-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="6" stroke="var(--muted)" strokeWidth="1.5" opacity="0.45" />
            </pattern>
            <clipPath id="dev-clip">
              <rect x={PAD.l} y={PAD.t} width={IW} height={IH} />
            </clipPath>
          </defs>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke={v === 0 ? "var(--muted)" : "var(--line)"} strokeWidth={v === 0 ? 1.5 : 1} />
              <text x={PAD.l - 6} y={y(v) + 4} textAnchor="end" fontSize="12" fill="var(--muted)">{axisPct(v)}</text>
            </g>
          ))}
          <g clipPath="url(#dev-clip)">
            <path d={bandPath} fill="var(--band)" opacity="0.55" />
            {bandEdges.map((d, i) => <path key={`be${i}`} d={d} fill="none" stroke="var(--ok)" strokeWidth="1" opacity="0.7" />)}
            {shades.map((s, i) => (
              <rect key={`s${i}`} x={x(s.a)} y={PAD.t} width={Math.max(2, r1(x(s.b) - x(s.a)))} height={IH} fill={s.dir > 0 ? "var(--warn)" : "var(--disc)"} opacity={0.16} />
            ))}
            {nas.map(([p, q], i) => (
              <rect key={`n${i}`} x={x(p)} y={PAD.t} width={Math.max(2, r1(x(q) - x(p)))} height={IH} fill="url(#dev-hatch)" />
            ))}
            {segs.map((s, i) =>
              s.length === 1 ? (
                <g key={`q${i}`}>
                  <line x1={x(s[0].t)} x2={x(s[0].t)} y1={y(s[0].sell)} y2={y(s[0].buy)} stroke="var(--fg)" strokeWidth="3" strokeLinecap="round" opacity="0.5" />
                  <circle cx={x(s[0].t)} cy={y(s[0].buy)} r="2.5" fill="var(--fg)" />
                  <circle cx={x(s[0].t)} cy={y(s[0].sell)} r="2.5" fill="var(--bg)" stroke="var(--fg)" strokeWidth="1.5" />
                </g>
              ) : (
                <g key={`q${i}`}>
                  <path d={"M" + s.map((q) => `${x(q.t)} ${y(q.buy)}`).join(" L") + " L" + [...s].reverse().map((q) => `${x(q.t)} ${y(q.sell)}`).join(" L") + " Z"} fill="var(--fg)" opacity="0.14" />
                </g>
              ),
            )}
            {devPath && <path d={devPath} fill="none" stroke="var(--fg)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
          </g>
          {shades.map((s, i) => {
            const w = x(s.b) - x(s.a);
            const full = shadeLabel(t, s, false);
            const short = shadeLabel(t, s, true);
            const text = w >= full.length * CHAR ? full : short;
            return text ?<text key={`sl${i}`} x={x(s.a) + 3} y={PAD.t - 7} fontSize="12" fontWeight="600" fill={s.dir > 0 ? "var(--warn)" : "var(--disc)"}>{text}</text> : null;
          })}
          {bandNow !== null && (
            <text x={PAD.l + 4} y={Math.max(PAD.t + 11, y(bandNow) - 4)} fontSize="12" fill="var(--ok)" {...halo}>{t("chart.band", { b: pctAbs(bandNow) })}</text>
          )}
          {nas.length > 0 && <text x={x(nas[0][0]) + 3} y={PAD.t + IH - 6} fontSize="12" fill="var(--muted)" {...halo}>{t("chart.na")}</text>}
          {endPt && <circle cx={x(endPt.t)} cy={y(endPt.v)} r="4" fill="var(--fg)" stroke="var(--card)" strokeWidth="2" />}
          {endLay.inside && ends.map((e, i) => (
            <g key={`e${i}`}>
              <text x={W - PAD.r + 8} y={Math.min(Math.max(endYs[i], PAD.t + 6), PAD.t + IH) + 4} fontSize="12" fontWeight="600" fill="var(--fg)">{e.text}</text>
            </g>
          ))}
          <text x={PAD.l} y={H - 8} textAnchor="start" fontSize="12" fill="var(--muted)">{hhmm(t0)}</text>
          <text x={x(xMid)} y={H - 8} textAnchor="middle" fontSize="12" fill="var(--muted)">{hhmm(xMid)}</text>
          <text x={W - PAD.r} y={H - 8} textAnchor="end" fontSize="12" fill="var(--muted)">{hhmm(t1)} · {t("chart.now")}</text>
          {a && (
            <g pointerEvents="none">
              <line x1={x(a.t)} x2={x(a.t)} y1={PAD.t} y2={PAD.t + IH} stroke="var(--fg)" strokeWidth="1" opacity="0.5" />
              {a.sell !== null && a.buy !== null ? (
                <>
                  <circle cx={x(a.t)} cy={y(a.buy)} r="3.5" fill="var(--fg)" stroke="var(--bg)" strokeWidth="1.5" />
                  <circle cx={x(a.t)} cy={y(a.sell)} r="3.5" fill="var(--bg)" stroke="var(--fg)" strokeWidth="1.5" />
                </>
              ) : (
                a.dev !== null && <circle cx={x(a.t)} cy={y(a.dev)} r="3.5" fill="var(--bg)" stroke="var(--fg)" strokeWidth="1.5" />
              )}
            </g>
          )}
        </svg>
      </div>
      {!endLay.inside && ends.length > 0 && (
        <p className="end-line" data-testid="end-line">{t("chart.end.latest", { v: ends.map((e) => e.text).reverse().join(" / ") })}</p>
      )}
      <p className="k legend" data-testid="chart-legend">{t("dev.legend")}</p>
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
                  <td>{pointLabel(t, p, episodes)}{p.s === "na" && p.why ? ` (${p.why})` : ""}</td>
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
      <div className="ep-lower">
      <h4>{t("dev.ep.title")}</h4>
      {long.length === 0 ? (
        <p className="dim">{t("dev.ep.none")}</p>
      ) : (
        <ul className="episodes" data-testid="episodes">
          {long.slice(0, 10).map((e) => (
            <li key={`${e.startSec}-${e.dir}`}>{episodeItem(t, e)}</li>
          ))}
        </ul>
      )}
      {brief.length > 0 && (
        <details className="brief" data-testid="brief-moves">
          <summary>{t("dev.ep.briefHead", { n: brief.length })}</summary>
          <ul className="episodes">
            {brief.map((e) => (
              <li key={`${e.startSec}-${e.dir}`}>{episodeItem(t, e)}</li>
            ))}
          </ul>
        </details>
      )}
      </div>
    </section>
  );
}

/** 「この画面の読み方と注意」に置くグラフの注記（グラフの下には置かない）。記録の始まりと保持（24 時間・再起動で消える）もここ */
export function DevNotes({ history }: { history: TokenHistory }) {
  const { t } = useT();
  if (history.sinceSec === null) return null;
  const last = history.points[history.points.length - 1];
  const recordSec = last ? last.t - history.sinceSec : 0;
  return (
    <>
      <p>{t("tok.read.chart")}</p>
      <p>{t("tok.read.same")}</p>
      <p data-testid="dev-records">{t("dev.records", { t: hhmm(history.sinceSec), d: durationText(t, recordSec) })}</p>
    </>
  );
}
