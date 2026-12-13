"use client";

import Link from "next/link";
import { VerdictChip } from "@/app/chip";
import { Hint } from "@/app/hint";
import { Liq } from "@/app/liq";
import { Spark } from "@/app/spark";
import { useDuration } from "@/app/sustain";
import { useT } from "@/app/i18n";
import { TokenIcon } from "@/app/tokenIcon";
import { WithinBand, bandAria } from "@/app/withinBand";
import { ariaSort, depthOf, feeNote, legsOf, nextSort, reasonCounts, reasonOf, type SortKey, type SortState } from "@/lib/boardLayout";
import { isChecking, labelOf, quoteAgeMin } from "@/lib/boardView";
import { durationText } from "@/lib/episodeText";
import { hhmm, lastTradeLabel, pct, pctAbs, usd } from "@/lib/format";
import { SUSTAIN_SEC } from "@/lib/params";
import type { BoardRow } from "@/lib/types";

type T = ReturnType<typeof useT>;
const lastShort = (b: BoardRow["poolLastTrade"]) => (b === "over1h" ? ">1h" : b ? `≤${b}` : "—");

/** 比較不可の一覧の中だけに出す赤い印（Unreliable pool price・Empty pool） */
function Flags({ r, t }: { r: BoardRow; t: T["t"] }) {
  return (
    <>
      {r.liquidityState === "empty" && <span className="badge alert" title={t("flag.empty.tip")}>{t("flag.empty")}</span>}
      {r.unreliable && <span className="badge alert" title={t("flag.unreliable.tip")}>{t("flag.unreliable")}</span>}
    </>
  );
}

/** 行の注記（今ある情報を短く出す。新しい計算はしない）。一覧の行には出さず、チップの tip と詳細ページに回す */
function rowNote(r: BoardRow, { t, d }: Pick<T, "t" | "d">): string | null {
  if (r.onchainNote === "routed-closer") return t("pq.note.routedCloser");
  if (r.onchainNote === "between") return t("pq.note.between", { fee: r.poolQuote?.feeRate != null ? pctAbs(r.poolQuote.feeRate * 1e4) : "—" });
  if (r.onchainNote === "within") return t("pq.note.within");
  if (labelOf(r) === "Differ" && r.poolDeviationBps != null) return t("board.note.differ", { n: pctAbs(r.poolDeviationBps) });
  const m = r.multiplier?.effective;
  if (m && (m >= 1.05 || m <= 0.95) && r.reference && r.rawDeviationBps !== null) {
    return t(r.rawDeviationBps >= 0 ? "board.note.higher" : "board.note.lower", { n: pctAbs(r.rawDeviationBps) });
  }
  return null;
}

/** チップのホバー・フォーカスで出す説明。行に書いていた文（Watching の文・In line の注記・倍率の注記・印）はここへ */
export function chipTip(r: BoardRow, { t, d }: Pick<T, "t" | "d">): string | null {
  const label = labelOf(r);
  if (label === "Not comparable") return r.why === "reference temporarily unavailable" ? d(r.why) : r.thinPool ? t("board.lowLiq") : r.why ? d(r.why) : null;
  const parts: string[] = [];
  if (label === "Watching") {
    parts.push(t("watch.tip"));
    if (r.sustain) parts.push(t("watch.note", { t: hhmm(r.sustain.sinceSec), d: durationText(t, r.sustain.durationSec), m: SUSTAIN_SEC / 60 }));
  }
  const note = rowNote(r, { t, d });
  if (note) parts.push(note);
  else if (label === "In line") parts.push(t("board.tip.inline"));
  if (r.sustain?.nearRestart) parts.push(t("watch.restart"));
  if (r.onchain) parts.push(t("pq.chip.tip"));
  if (r.refLagging) parts.push(t("lag.chip.tip"));
  if (r.quote?.state === "confirmed" && !r.onchain) {
    const age = quoteAgeMin(r);
    parts.push(age === null ? t("q.checked.tip") : `${t("q.checked.tip")} (${age === 0 ? t("q.ageNow") : t("q.age", { n: age })})`);
  }
  if (r.thin && r.liquidityState !== "empty") parts.push(t("flag.thin.tip"));
  if (r.old) parts.push(t("flag.stale.tip"));
  return parts.join(" ") || null;
}

/** 判定のチップ + 短い注記（続いている時間か手数料だけ。文章は置かない） */
function VerdictCell({ r, tt }: { r: BoardRow; tt: T }) {
  const { t } = tt;
  const dur = useDuration();
  const label = labelOf(r);
  const checked = (r.quote?.state === "confirmed" && !r.onchain) || !!r.onchain;
  const fee = feeNote(r);
  const short = r.sustain && label !== "Not comparable" ? dur(r.sustain.durationSec) : fee !== null && label !== "Not comparable" ? t("board.fee", { f: pctAbs(fee * 1e4) }) : null;
  return (
    <span className="verdict">
      <Hint text={chipTip(r, tt)} className="chip-hint">
        <VerdictChip label={label} checked={checked} checking={isChecking(r)} />
      </Hint>
      {short && <span className="vshort">{short}</span>}
    </span>
  );
}

function Within({ r, t }: { r: BoardRow; t: T["t"] }) {
  const nc = labelOf(r) === "Not comparable";
  const a = bandAria(r.deviationBps, r.bandBps);
  const label = t(labelOf(r) === "In line" ? "board.within.aria" : "board.within.ariaOut", a);
  const l = legsOf(r);
  // 太い線 = このプールで売る価格〜買う価格。無い行は最後の約定の点だけ
  const bar = !nc && l.sell !== null && l.buy !== null
    ? <WithinBand deviationBps={r.poolDeviationBps ?? r.deviationBps} poolQuoteSides={{ sellBps: l.sell, buyBps: l.buy }} bandBps={r.bandBps} label={label} labelNone={t("board.within.none")} />
    : <WithinBand hollow={isChecking(r)} deviationBps={nc ? null : r.deviationBps} bandBps={nc ? null : r.bandBps} label={label} labelNone={t("board.within.none")} />;
  // バーの右に、その行の信頼幅（帯の半幅）を数字で添える。バーだけでは「範囲内」の理由（幅がどれだけか）が読めない
  if (nc || r.bandBps == null) return bar;
  return <span className="wb-row">{bar}<span className="wb-band" translate="no">±{pctAbs(r.bandBps)}</span></span>;
}

function Depth({ r, t }: { r: BoardRow; t: T["t"] }) {
  const d = depthOf(r);
  if (d.usd === null) return <span className="dim">—</span>;
  if (d.reported) return <span className="dim" title={t("board.depth.reportedTip")}>{usd(d.usd, 0)} <small className="rep">{t("board.depth.reported")}</small></span>;
  return <span>{d.atLeast ? t("board.depth.more", { v: usd(d.usd, 0) }) : usd(d.usd, 0)}</span>;
}

function PerShare({ r, t }: { r: BoardRow; t: T["t"] }) {
  if (r.thinPool) return <span className="dim">{t("board.lowLiq")}</span>;
  return <span>{usd(r.perShare)}</span>;
}

function TokenName({ r }: { r: BoardRow }) {
  return (
    <span className="tkn" title={r.mint}>
      <TokenIcon ticker={r.ticker} src={r.iconUrl} />
      <span className="tkn-text">
        <span translate="no"><Link href={`/token/${encodeURIComponent(r.ticker)}`} className="rowlink"><strong>{r.ticker}</strong></Link></span>
        {r.name && <span className="co">{r.name}</span>}
      </span>
    </span>
  );
}

function Row({ r, tt }: { r: BoardRow; tt: T }) {
  const { t } = tt;
  const l = legsOf(r);
  const nc = labelOf(r) === "Not comparable";
  return (
    <tr className="trow">
      <td><TokenName r={r} />{nc && <Flags r={r} t={t} />}</td>
      <td className="left"><VerdictCell r={r} tt={tt} /></td>
      {l.sell !== null && l.buy !== null ? (
        <>
          <td className="num">{pct(l.sell)}</td>
          <td className="num">{pct(l.buy)}</td>
        </>
      ) : (
        <td className="num single" colSpan={2}>{l.single === null ? <span className="dim">—</span> : <span title={t("board.single.tip")}>{pct(l.single)}</span>}</td>
      )}
      <td className="left"><Within r={r} t={t} /></td>
      <td className="left"><Spark points={r.spark} /></td>
      <td className="num"><PerShare r={r} t={t} /></td>
      <td className="num"><Depth r={r} t={t} /></td>
      <td className="num dim" title={t("board.lastTrade.tip", { t: tt.d(lastTradeLabel(r.poolLastTrade)) })}>{lastShort(r.poolLastTrade)}</td>
    </tr>
  );
}

function SortTh({ k, sort, onSort, label, help }: { k: Exclude<SortKey, "default">; sort: SortState; onSort: (s: SortState) => void; label: string; help: string }) {
  const as = ariaSort(sort, k);
  return (
    <th scope="col" className="sortable num" aria-sort={as}>
      <button type="button" title={help} onClick={() => onSort(nextSort(sort, k))}>
        {label}
        <span className="sortmark" aria-hidden="true">{as === "ascending" ? "▲" : as === "descending" ? "▼" : "↕"}</span>
      </button>
    </th>
  );
}

export function BoardTable({ rows, tt, sort, onSort }: { rows: BoardRow[]; tt: T; sort: SortState; onSort: (s: SortState) => void }) {
  const { t } = tt;
  return (
    <div className="table-wrap board">
      <table>
        <thead>
          <tr>
            <th scope="col">{t("board.col.token")}</th>
            <th scope="col" className="left">{t("board.col.verdict")}</th>
            <SortTh k="sell" sort={sort} onSort={onSort} label={t("board.col.sell")} help={t("board.help.sell")} />
            <SortTh k="buy" sort={sort} onSort={onSort} label={t("board.col.buy")} help={t("board.help.buy")} />
            <th scope="col" className="left" title={t("board.help.band")}>{t("board.col.band")}</th>
            <th scope="col" className="left">{t("board.col.spark")}</th>
            <SortTh k="price" sort={sort} onSort={onSort} label={t("board.col.perShare")} help={t("board.help.price")} />
            <SortTh k="depth" sort={sort} onSort={onSort} label={t("board.col.depth")} help={t("board.help.depth")} />
            <th scope="col" className="num">{t("board.col.last")}</th>
          </tr>
        </thead>
        <tbody>{rows.map((r) => <Row key={r.mint} r={r} tt={tt} />)}</tbody>
      </table>
    </div>
  );
}

/** 狭い画面用: 1 銘柄 1 枚（アイコン・ティッカー・チップと継続時間 / 売ると・買うと / 小さなバー）。横スクロール無し */
export function Cards({ rows, tt }: { rows: BoardRow[]; tt: T }) {
  const { t } = tt;
  return (
    <div className="cards">
      {rows.map((r) => {
        const l = legsOf(r);
        return (
          <div className="mcard" key={r.mint}>
            <div className="top">
              <TokenName r={r} />
              <VerdictCell r={r} tt={tt} />
            </div>
            <div className="legs">
              {l.sell !== null && l.buy !== null ? (
                <>
                  <span><span className="dim">{t("board.col.sell")}</span> <b>{pct(l.sell)}</b></span>
                  <span><span className="dim">{t("board.col.buy")}</span> <b>{pct(l.buy)}</b></span>
                </>
              ) : (
                <span><span className="dim">{t("board.col.single")}</span> <b>{l.single === null ? "—" : pct(l.single)}</b></span>
              )}
            </div>
            <Within r={r} t={t} />
          </div>
        );
      })}
    </div>
  );
}

/** 表の下の 1 枚: 比較できない銘柄。理由の内訳のチップ + 開くと理由つきの簡素な表（details） */
export function NotComparable({ rows, tt }: { rows: BoardRow[]; tt: T }) {
  const { t, d } = tt;
  if (rows.length === 0) return null;
  const counts = reasonCounts(rows);
  return (
    <details className="nc" data-testid="not-comparable">
      <summary>
        <span className="nc-title">{t("board.nc.title", { n: rows.length })}</span>
        <span className="nc-chips">
          {counts.map((c) => <span key={c.id} className="nc-chip">{t(`board.nc.${c.id}` as const)} {c.n}</span>)}
        </span>
        <span className="nc-open">{t("board.nc.open")}</span>
      </summary>
      <div className="table-wrap fit nc-table">
        <table>
          <thead>
            <tr>
              <th scope="col">{t("board.col.token")}</th>
              <th scope="col" className="left">{t("board.nc.reason")}</th>
              <th scope="col" className="num">{t("board.col.perShare")}</th>
              <th scope="col" className="num">{t("board.col.ref")}</th>
              <th scope="col" className="num">{t("board.col.liq")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.mint} className="trow">
                <td><TokenName r={r} /><Flags r={r} t={t} /></td>
                <td className="left wrap">{reasonOf(r) === "empty" ? t("board.note.empty", { cg: usd(r.cgReserveUsd, 0), on: usd(r.reserveUsd, 0) }) : chipTip(r, { t, d }) ?? "—"}</td>
                <td className="num"><PerShare r={r} t={t} /></td>
                <td className="num">{r.reference ? usd(r.reference.price) : <span className="dim">{r.why === "reference temporarily unavailable" ? t("board.unavail") : t("board.noRef")}</span>}</td>
                <td className="num"><Liq value={r.reserveUsd} cg={r.cgReserveUsd} state={r.liquidityState} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
