"use client";

import { useRef } from "react";
import { useT } from "@/app/i18n";
import { useWidth } from "@/app/useWidth";
import { axisPct, confLine, priceTable, rawNowLine, routedLineText, scaleLabels, scaleRange, scaleTicks, type NowObs, type PriceTable } from "@/lib/readable";
import { ageLabel, lastTradeLabel, pct, pctAbs, usd } from "@/lib/format";
import { MIN_BAND_BPS } from "@/lib/params";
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

/** 表の行（結論の一文・表・目盛り図・グラフの右端は、すべてここから出る同じ値） */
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
const MID = 52;
const CHAR = 6.6; // 12px の文字 1 つの幅のおおよそ（ラベルを枠に収める計算用）

/** 補助の目盛り図: 横軸は参照との差（%）。上段 = 参照の文字（線の真上）と売り・買いのラベル、中段 = 帯・点・太い線、下段 = 帯の両端の数字と軸。
 *  ラベルどうし・参照の線とは 4px 以上離す（重なるときは点のある側へ逃がす）。文字は 12px。色だけに頼らない（線の太さ・点の形・文字）。表と同じ内容の aria-label */
function ScaleChart({ pts, bandBps, aria, tt }: { pts: Pt[]; bandBps: number; aria: string; tt: TT }) {
  const { t } = tt;
  const box = useRef<HTMLDivElement | null>(null);
  const W = Math.max(useWidth(box, 360), 280);
  const R = scaleRange(bandBps, pts.map((p) => p.bps));
  const x = (v: number) => Math.round((PAD + ((v + R) / (2 * R)) * (W - 2 * PAD)) * 10) / 10;
  const text = (p: Pt) => t(p.kind === "sell" ? "tok.scale.sell" : p.kind === "buy" ? "tok.scale.buy" : "tok.scale.last", { v: pct(p.bps) });
  const items = pts.map((p) => ({ x: x(p.bps), w: text(p).length * CHAR }));
  const lefts = scaleLabels(items, x(0), W - 2);
  const line = pts.filter((p) => p.kind !== "last");
  const lo = line.length === 2 ? Math.min(line[0].bps, line[1].bps) : null;
  const hi = line.length === 2 ? Math.max(line[0].bps, line[1].bps) : null;
  return (
    <div ref={box} className="scale-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={aria} data-testid="scale-chart">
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
          <text key={`l${p.kind}`} x={lefts[i]} y={33} textAnchor="start" fontSize="12" fontWeight="600" fill="var(--fg)">{text(p)}</text>
        ))}
        <line x1={PAD} x2={W - PAD} y1={100} y2={100} stroke="var(--line)" />
        {scaleTicks(R).map((v) => (
          <g key={v}>
            <line x1={x(v)} x2={x(v)} y1={100} y2={104} stroke="var(--muted)" />
            <text x={x(v)} y={118} textAnchor="middle" fontSize="12" fill="var(--muted)">{axisPct(v)}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

/** 「いまの価格」: 3 行の表（参照・売り・買い）→ 小さな行（Pool quote now・経路見積り・サイズと手数料・同じ時刻で比べている旨）→ 補助の目盛り図。判定の計算には触れない */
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
  return (
    <section className="pricenow" aria-label={t("tok.price.title")}>
      <h2>{t("tok.price.title")}</h2>
      <div className="table-wrap price-now">
        <table>
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">{t("tok.price.title")}</span></th>
              <th scope="col">{t("tok.price.col.price")}</th>
              <th scope="col">{t("tok.price.col.diff")}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">
                {t("tok.price.ref")}
                <span className="co">{t("tok.price.refNote", { n: d.reference?.nFresh ?? "—", age: ageLabel(d.reference?.ageSec) })}</span>
              </th>
              <td>{usd(ref)}</td>
              <td className="dim">{t("tok.price.base")}</td>
            </tr>
            {tbl.rows.map((r) => (
              <tr key={`${r.key}${r.routed}`}>
                <th scope="row">{name(r)}</th>
                <td>{usd(r.price)}</td>
                <td>{pct(r.bps)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sizeNote && <p className="notes" data-testid="size-note">{sizeNote}</p>}
      {rawNow && <p className="notes" data-testid="raw-now">{rawNow}</p>}
      {tbl.routedLine && (
        <p className="notes" data-testid="routed-line">
          {routedLineText(t, tbl.routedLine)}
          {via ? ` · ${t("tok.via", { v: via })}` : ""}
        </p>
      )}
      {!tbl.routedLine && tbl.rows[0].routed && via && <p className="notes">{t("tok.via", { v: via })}</p>}
      {why && <p className="notes">{why}</p>}
      {comparedAt && <p className="notes" data-testid="compared-at">{comparedAt}</p>}
      {band !== null && pts.length > 0 && <ScaleChart pts={pts} bandBps={band} aria={aria} tt={tt} />}
      {d.judgement && (
        <p className="notes" data-testid="conf-line">
          {confLine(t, d.judgement, MIN_BAND_BPS, ageLabel(d.reference?.ageSec))}
        </p>
      )}
    </section>
  );
}
