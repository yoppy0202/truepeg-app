"use client";

import { useRef } from "react";
import { Hint } from "@/app/hint";
import { useT } from "@/app/i18n";
import { useWidth } from "@/app/useWidth";
import { axisPct, priceTable, rawNowLine, routedLineText, scaleLayout, scaleRange, textWidth12, scaleTicks, type NowObs, type PriceTable } from "@/lib/readable";
import { lastTradeLabel, pct, pctAbs, usd } from "@/lib/format";
import { REF_TOP_N } from "@/lib/params";
import { viaText } from "@/lib/quoteSource";
import type { TokenDetail } from "@/lib/detail";

type TT = ReturnType<typeof useT>;

/** Pool quote が出せないときの理由（計算中・未対応の DEX・トークンの種類・計算失敗）。出せているとき null。値は作らない */
export function pqNote(d: TokenDetail, tt: TT): string | null {
  const { t } = tt;
  const pq = d.poolQuote;
  if (!pq || pq.state === "pending") return t("tok.card.pq.pending");
  if (pq.state === "ok") return null;
  const dex = pq.kind === "unsupported-dex" ? /\(([^)]+)\)$/.exec(pq.why ?? "")?.[1] : undefined;
  if (pq.kind === "unsupported-dex") return `${t("tok.card.pq.unsupported")}${dex ? ` (${dex})` : ""}`;
  if (pq.kind === "unsupported-token") return t("tok.card.pq.token");
  return pq.why ? t("tok.card.pq.why", { why: tt.d(pq.why) }) : t("tok.card.pq.failed");
}

/** 表の行（結論の一文・タイル・目盛り図・グラフの右端は、すべてここから出る同じ値） */
export function tableOf(d: TokenDetail): PriceTable {
  const ref = d.reference?.price ?? null;
  const poolDev = d.poolDeviationBps ?? d.deviationBps;
  return priceTable({ refPrice: ref, poolQuote: d.poolQuote, executable: d.executable, lastPrice: ref !== null && poolDev !== null ? ref * (1 + poolDev / 1e4) : null, lastBps: poolDev });
}

/** グラフの最新の点にする観測: 表が Pool quote の Sell_ref・Buy_ref（参照の時刻に引き戻した値）で作られているときだけ */
export function nowObsOf(d: TokenDetail, tbl: PriceTable): NowObs | null {
  const [s, b] = tbl.rows;
  if (d.comparedAt === null || !s || !b || s.key !== "sell" || s.routed) return null;
  return { t: d.comparedAt, sellBps: s.bps, buyBps: b.bps, devBps: d.deviationBps };
}

type Pt = { kind: "sell" | "buy" | "last"; bps: number };
const H = 124;
const PAD = 30;
const MID0 = 52;

/** 補助の目盛り図: 横軸は参照との差（%）。上段 = 参照の文字（線の真上）と売り・買いのラベル、中段 = 帯・点・太い線、下段 = 帯の両端の数字と軸。
 *  ラベルどうし・参照の線とは 4px 以上離す（重なるときは点のある側へ逃がす）。文字は 12px。色だけに頼らない（線の太さ・点の形・文字）。表と同じ内容の aria-label */
function ScaleChart({ pts, bandBps, aria, tt }: { pts: Pt[]; bandBps: number; aria: string; tt: TT }) {
  const { t } = tt;
  const box = useRef<HTMLDivElement | null>(null);
  const W = Math.max(useWidth(box, 360), 280);
  const R = scaleRange(bandBps, pts.map((p) => p.bps));
  const x = (v: number) => Math.round((PAD + ((v + R) / (2 * R)) * (W - 2 * PAD)) * 10) / 10;
  const text = (p: Pt) => t(p.kind === "sell" ? "tok.scale.sell" : p.kind === "buy" ? "tok.scale.buy" : "tok.scale.last", { v: pct(p.bps) });
  const items = pts.map((p) => ({ x: x(p.bps), w: textWidth12(text(p)) }));
  const lay = scaleLayout(items, x(0), W - 2);
  const dy = lay.row.some((r) => r === 1) ? 16 : 0; // 2 段のときは下の図を 16px 下げる
  const MID = MID0 + dy;
  const Hh = H + dy;
  const line = pts.filter((p) => p.kind !== "last");
  const lo = line.length === 2 ? Math.min(line[0].bps, line[1].bps) : null;
  const hi = line.length === 2 ? Math.max(line[0].bps, line[1].bps) : null;
  return (
    <div ref={box} className="scale-wrap">
      <svg viewBox={`0 0 ${W} ${Hh}`} width={W} height={Hh} role="img" aria-label={aria} data-testid="scale-chart">
        <rect x={x(-bandBps)} y={MID - 10} width={x(bandBps) - x(-bandBps)} height={20} rx={4} fill="var(--band)" />
        <line x1={PAD} x2={W - PAD} y1={MID} y2={MID} stroke="var(--line)" strokeWidth={2} />
        {[-bandBps, bandBps].map((v) => (
          <g key={v}>
            <line x1={x(v)} x2={x(v)} y1={MID - 10} y2={MID + 22} stroke="var(--ok)" strokeWidth={1.5} strokeDasharray="2 3" />
            <text x={x(v)} y={MID + 36} textAnchor="middle" fontSize="12" fill="var(--fg)">{v < 0 ? "−" : "+"}{pctAbs(bandBps)}</text>
          </g>
        ))}
        <line x1={x(0)} x2={x(0)} y1={16} y2={MID + 20} stroke="var(--fg)" strokeWidth={1.5} />
        <text x={x(0)} y={12} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--fg)">{t("tok.scale.ref")}</text>
        {lo !== null && hi !== null && <line x1={x(lo)} x2={x(hi)} y1={MID} y2={MID} stroke="var(--fg)" strokeWidth={6} strokeLinecap="round" />}
        {pts.map((p) =>
          p.kind === "buy" ? (
            <circle key={p.kind} cx={x(p.bps)} cy={MID} r={6} fill="var(--card)" stroke="var(--fg)" strokeWidth={3} />
          ) : (
            <circle key={p.kind} cx={x(p.bps)} cy={MID} r={p.kind === "sell" ? 6 : 5} fill={p.kind === "sell" ? "var(--fg)" : "var(--warn)"} stroke="var(--card)" strokeWidth={1.5} />
          ),
        )}
        {pts.map((p, i) => (
          <text key={`l${p.kind}`} x={lay.left[i]} y={33 + lay.row[i] * 15} textAnchor="start" fontSize="12" fontWeight="600" fill="var(--fg)">{text(p)}</text>
        ))}
        <line x1={PAD} x2={W - PAD} y1={100 + dy} y2={100 + dy} stroke="var(--line)" />
        {scaleTicks(R).map((v) => (
          <g key={v}>
            <line x1={x(v)} x2={x(v)} y1={100 + dy} y2={104 + dy} stroke="var(--muted)" />
            <text x={x(v)} y={118 + dy} textAnchor="middle" fontSize="12" fill="var(--muted)">{axisPct(v)}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function Tile({ k, price, sub, ref0 = false }: { k: string; price: string; sub: string; ref0?: boolean }) {
  return (
    <div className={ref0 ? "tile ref" : "tile"}>
      <div className="k">{k}</div>
      <div className="tile-price">{price}</div>
      <div className="tile-sub">{sub}</div>
    </div>
  );
}

/** 「いまの価格」: 3 枚の数字のタイル（売ると・参照価格・買うと）→ 目盛り図 → 1 行の補足（$1,000・手数料・経路見積り）。値の出どころは指示 30 のまま（同じ観測の同じ値）。判定の計算には触れない。
 *  注記（信頼幅の式など）は下の「この画面の読み方と注意」に集めた */
export function PriceNow({ d, tt, comparedAt }: { d: TokenDetail; tt: TT; comparedAt: string | null }) {
  const { t } = tt;
  const ref = d.reference?.price ?? null;
  if (ref === null) return null;
  const band = d.judgement?.bandBps ?? null;
  const tbl = tableOf(d);
  const name = (r: (typeof tbl.rows)[number]) => t(r.key === "last" ? "tok.price.last" : r.key === "sell" ? (r.routed ? "tok.price.sellR" : "tok.price.sell") : r.routed ? "tok.price.buyR" : "tok.price.buy");
  const pts: Pt[] = tbl.rows.filter((r) => r.bps !== null).map((r) => ({ kind: r.key, bps: r.bps as number }));
  const why = d.poolQuote?.state === "ok" ? null : pqNote(d, tt);
  const via = viaText(d.executable?.source);
  const pq = d.poolQuote?.state === "ok" ? d.poolQuote : null;
  const fee = pq?.feeRate != null ? t("tok.price.fee", { fee: pctAbs(pq.feeRate * 1e4) }) : "";
  const sizeNote = tbl.rows[0].key === "last" ? null : t("tok.price.sizeNote", { fee, last: tt.d(lastTradeLabel(d.mainLastTrade as never)) });
  const computedAt = pq?.ageSec != null ? d.asOf - pq.ageSec : d.asOf;
  const rawNow = rawNowLine(t, tbl.rawNow, computedAt);
  const aria = t("tok.price.aria", { ref: usd(ref), rows: tbl.rows.map((r) => `${name(r)} ${usd(r.price)} (${pct(r.bps)})`).join(". "), band: pctAbs(band) });
  const refTile = <Tile key="ref" ref0 k={t("tok.price.ref")} price={usd(ref)} sub={t("tok.price.refNote", { n: REF_TOP_N })} />;
  const sideTile = (r: (typeof tbl.rows)[number]) => <Tile key={`${r.key}${r.routed}`} k={name(r)} price={usd(r.price)} sub={r.bps === null ? "—" : t("tok.tile.vs", { p: pct(r.bps) })} />;
  const tiles = tbl.rows.length === 2 ? [sideTile(tbl.rows[0]), refTile, sideTile(tbl.rows[1])] : [refTile, ...tbl.rows.map(sideTile)];
  return (
    <section className="card pricenow" aria-label={t("tok.price.title")}>
      <div className="card-head">
        <h2>{t("tok.price.title")}</h2>
        {(comparedAt || rawNow) && (
          <span className="k" data-testid="compared-at">
            {comparedAt}
            {rawNow && (
              <Hint text={rawNow} className="info">
                <span className="info-i" aria-label={t("tok.info.rawNow")} role="img" data-testid="raw-now">ⓘ</span>
              </Hint>
            )}
          </span>
        )}
      </div>
      <div className={tbl.rows.length === 2 ? "tiles" : "tiles two"}>{tiles}</div>
      {band !== null && pts.length > 0 && <ScaleChart pts={pts} bandBps={band} aria={aria} tt={tt} />}
      <p className="k" data-testid="size-note">
        {[
          sizeNote,
          tbl.routedLine ? routedLineText(t, tbl.routedLine) + (via ? ` · ${t("tok.via", { v: via })}` : "") : null,
          !tbl.routedLine && tbl.rows[0].routed && via ? t("tok.via", { v: via }) : null,
          why,
        ].filter(Boolean).join(" · ")}
      </p>
    </section>
  );
}
