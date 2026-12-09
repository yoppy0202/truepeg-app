"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { VerdictChip } from "@/app/chip";
import { SustainBadge, WatchNote } from "@/app/sustain";
import { EpisodeBand } from "@/app/episodeBand";
import { Spark } from "@/app/spark";
import { useT } from "@/app/i18n";
import { Liq } from "@/app/liq";
import { TokenCell } from "@/app/tokenCell";
import { Term } from "@/app/tip";
import { WithinBand, bandAria } from "@/app/withinBand";
import { gapCells, isChecking, labelOf, liquidityProgress, quoteAgeMin, summarizeChecking } from "@/lib/boardView";
import { limitNotice } from "@/lib/limitNotice";
import { durationLabel, hhmm, lastTradeLabel, pct, pctAbs, pctRange, usd } from "@/lib/format";
import { MIN_RESERVE_USD, REF_FRESH_MIN, REF_TOP_N } from "@/lib/params";
import { introParts } from "@/lib/intro";
import { isSidesNote } from "@/lib/poolQuoteVerdict";
import { marketInfo } from "@/lib/fairvalue";
import type { VerdictLabel } from "@/lib/band";
import type { Key } from "@/lib/i18n";
import type { Board, BoardRow } from "@/lib/types";

type T = ReturnType<typeof useT>;
type Filter = "all" | "checking" | VerdictLabel;
const FILTERS: { id: Filter; key: Key }[] = [
  { id: "all", key: "board.f.all" },
  { id: "In line", key: "v.inline" },
  { id: "Premium", key: "v.premium" },
  { id: "Discount", key: "v.discount" },
  { id: "Watching", key: "board.f.watching" },
  { id: "Differ", key: "v.differShort" },
  { id: "Not comparable", key: "v.na" },
];

/** 一覧の並び（指示 28）: 続いているもの（Premium・Discount）→ Watching → それ以外の比較できる行 → Not comparable。同じ段の中は元の順序のまま */
const RANK: Partial<Record<VerdictLabel, number>> = { Premium: 0, Discount: 0, Watching: 1, "Not comparable": 3 };
const ordered = (rows: BoardRow[]) => [...rows].sort((a, b) => (RANK[labelOf(a)] ?? 2) - (RANK[labelOf(b)] ?? 2));
/** 売り側の差で決める（Premium）か、買い側の差で決める（Discount）か。Watching は差の向きで決める */
const isDown = (r: BoardRow) => labelOf(r) === "Discount" || (labelOf(r) === "Watching" && (r.deviationBps ?? 0) < 0);

const lastShort = (b: BoardRow["poolLastTrade"]) => (b === "over1h" ? ">1h" : b ? `≤${b}` : "—");

function Flags({ r, t }: { r: BoardRow; t: T["t"] }) {
  const nc = labelOf(r) === "Not comparable";
  return (
    <>
      {!nc && r.liquidityState === "empty" && <span className="badge alert" title={t("flag.empty.tip")}>{t("flag.empty")}</span>}
      {!nc && r.thin && r.liquidityState !== "empty" && <span className="badge" title={t("flag.thin.tip")}>{t("flag.thin")}</span>}
      {!nc && r.old && <span className="badge" title={t("flag.stale.tip")}>{t("flag.stale")}</span>}
      {r.unreliable && <span className="badge alert" title={t("flag.unreliable.tip")}>{t("flag.unreliable")}</span>}
    </>
  );
}

/** 行の注記（今ある情報を短く出す。新しい計算はしない） */
function rowNote(r: BoardRow, { t, d }: Pick<T, "t" | "d">): string | null {
  if (labelOf(r) === "Not comparable") {
    if (r.liquidityState === "empty") return t("board.note.empty", { cg: usd(r.cgReserveUsd, 0), on: usd(r.reserveUsd, 0) });
    if (r.why === "reference temporarily unavailable") return d(r.why);
    return r.thinPool ? t("board.lowLiq") : d(r.why);
  }
  // Pool quote（onchain）で決まった行の注記。経路の見積もりの同じ側が範囲内 / 参照価格は、このプールの売値と買値の間にある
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

function VerdictCell({ r, tt }: { r: BoardRow; tt: T }) {
  const { t, d } = tt;
  const label = labelOf(r);
  const checked = r.quote?.state === "confirmed" && !r.onchain;
  const note = label === "Watching" ? null : rowNote(r, tt);
  return (
    <span className="verdict" title={label === "Not comparable" ? d(r.why) : label === "Watching" ? t("watch.tip") : undefined}>
      <VerdictChip label={label} checked={checked || !!r.onchain} checking={isChecking(r)} />
      <SustainBadge s={r.sustain} />
      <WatchNote s={r.sustain} />
      {r.onchain && <span className="badge onchain" title={t("pq.chip.tip")}>{t("pq.chip")}</span>}
      {r.refLagging && <span className="badge" title={t("lag.chip.tip")}>{t("lag.chip")}</span>}
      {checked && quoteAgeMin(r) === null && <span className="badge" title={t("q.checked.tip")}>{t("q.checked")}</span>}
      {checked && quoteAgeMin(r) !== null && <span className="badge" title={t("q.checked.tip")}>{quoteAgeMin(r) === 0 ? t("q.ageNow") : t("q.age", { n: quoteAgeMin(r) as number })}</span>}
      {note && <span className="rownote">{note}</span>}
    </span>
  );
}

function Within({ r, t }: { r: BoardRow; t: T["t"] }) {
  const nc = labelOf(r) === "Not comparable";
  const a = bandAria(r.deviationBps, r.bandBps);
  const inside = labelOf(r) === "In line";
  const ref = r.reference?.price ?? null;
  const dev = (v: number | null | undefined) => (v && ref ? (v / ref - 1) * 1e4 : null);
  const label = t(inside ? "board.within.aria" : "board.within.ariaOut", a);
  // 太い線 = このプールで売る価格〜買う価格。Pool quote（onchain の行）があればそれ。無く、経路の見積もりの Sell・Buy だけがある行（confirmed・differ）は、その値を太い線として描く。
  // 経路の見積もりの破線は Board には描かない（詳細ページで文として読める）。プール価格（最後の約定）= 小さな点
  if (r.onchain && !nc && ref && r.poolQuote?.state === "ok") {
    return <WithinBand deviationBps={r.poolDeviationBps ?? r.deviationBps} poolQuoteSides={{ sellBps: dev(r.poolQuote.sellPerShare), buyBps: dev(r.poolQuote.buyPerShare) }} bandBps={r.bandBps} label={label} labelNone={t("board.within.none")} />;
  }
  if (!nc && ref && r.quote && (r.quote.state === "confirmed" || r.quote.state === "differ") && r.quote.sellPerShare != null && r.quote.buyPerShare != null) {
    return <WithinBand deviationBps={r.poolDeviationBps ?? r.deviationBps} poolQuoteSides={{ sellBps: dev(r.quote.sellPerShare), buyBps: dev(r.quote.buyPerShare) }} bandBps={r.bandBps} label={label} labelNone={t("board.within.none")} />;
  }
  return <WithinBand hollow={isChecking(r)} deviationBps={nc ? null : r.deviationBps} bandBps={nc ? null : r.bandBps} label={label} labelNone={t("board.within.none")} />;
}

function PerShare({ r, t }: { r: BoardRow; t: T["t"] }) {
  if (r.thinPool) return <span className="dim">{t("board.lowLiq")}</span>;
  // 比較できない行の価格は、薄い色で出す（読み取る数字として強調しない）
  return <span className={labelOf(r) === "Not comparable" ? "price-dim" : undefined}>{usd(r.perShare)}</span>;
}

function VsCell({ r, t }: { r: BoardRow; t: T["t"] }) {
  const { premium } = gapCells(r);
  if (labelOf(r) === "Not comparable") return <span className="dim">—</span>;
  if (r.onchain && r.reference && r.poolQuote?.state === "ok") {
    const ref = r.reference.price;
    const dev = (v: number | null | undefined) => (v ? pct((v / ref - 1) * 1e4) : "—");
    // In line（参照が売値と買値の間）: Sell と Buy の 2 行。Premium は Sell の差、Discount は Buy の差（取引できる値段で決める）
    if (isSidesNote(r.onchainNote)) {
      return (
        <span className="differ-pct">
          <span>{t("board.vs.sell", { p: dev(r.poolQuote.sellPerShare) })}</span> <span>{t("board.vs.buy", { p: dev(r.poolQuote.buyPerShare) })}</span>
        </span>
      );
    }
    return (
      <span>
        <span>{t(isDown(r) ? "board.vs.buy" : "board.vs.sell", { p: pct(r.deviationBps) })}</span> <span className="dim">{pctRange(r.bandBps)}</span>
      </span>
    );
  }
  if (labelOf(r) === "Differ") {
    // プールと見積もりの両方を出す（どちらにも丸めない）
    return (
      <span className="differ-pct">
        <span>{t("board.differ.pool", { p: pct(r.deviationBps) })}</span> <span>{t("board.differ.quote", { q: pct(r.quote?.midDeviationBps ?? null) })}</span>
      </span>
    );
  }
  return (
    <span className={isChecking(r) ? "dim-pct" : undefined}>
      <span>{premium}</span> <span className="dim">{pctRange(r.bandBps)}</span>
    </span>
  );
}

function Row({ r, tt }: { r: BoardRow; tt: T }) {
  const { t, d } = tt;
  const m = r.multiplier;
  return (
    <tr>
      <td><TokenCell ticker={r.ticker} name={r.name} mint={r.mint} poolAddress={r.poolAddress} /><Flags r={r} t={t} /></td>
      <td><PerShare r={r} t={t} /></td>
      <td>{r.reference ? usd(r.reference.price) : <span className="dim">{r.why === "reference temporarily unavailable" ? t("board.unavail") : t("board.noRef")}</span>}</td>
      <td><VsCell r={r} t={t} /></td>
      <td><Within r={r} t={t} /><Spark points={r.spark} /></td>
      <td className="left"><VerdictCell r={r} tt={tt} /></td>
      <td><Liq value={r.reserveUsd} cg={r.cgReserveUsd} state={r.liquidityState} block /></td>
      <td>
        {m ? m.effective.toFixed(5) : <span className="dim">—</span>}
        {m?.pending && m.next && <span className="co warn">{t("board.mult.next", { n: m.next.toFixed(5), d: durationLabel((r.secondsToChange ?? 0) / 60) })}</span>}
      </td>
      <td className="dim" title={t("board.lastTrade.tip", { t: d(lastTradeLabel(r.poolLastTrade)) })}>{lastShort(r.poolLastTrade)}</td>
      <td><Link href={`/check?token=${encodeURIComponent(r.ticker)}`}>{t("board.check")}</Link></td>
    </tr>
  );
}

function BoardTable({ rows, tt }: { rows: BoardRow[]; tt: T }) {
  const { t } = tt;
  return (
    <div className="table-wrap board">
      <table>
        <thead>
          <tr>
            <th scope="col">{t("board.col.token")}</th>
            <th scope="col">{t("board.col.perShare")}</th>
            <th scope="col">{t("board.col.ref")}</th>
            <th scope="col">{t("board.col.vs")}</th>
            <th scope="col"><Term t="Within band" /></th>
            <th scope="col" className="left">{t("board.col.verdict")}</th>
            <th scope="col">{t("board.col.liq")}</th>
            <th scope="col">{t("board.col.mult")}</th>
            <th scope="col">{t("board.col.last")}</th>
            <th scope="col">{t("board.col.check")}</th>
          </tr>
        </thead>
        <tbody>{rows.map((r) => <Row key={r.mint} r={r} tt={tt} />)}</tbody>
      </table>
    </div>
  );
}

/** 狭い画面用: 1 銘柄 1 枚 */
function Cards({ rows, tt }: { rows: BoardRow[]; tt: T }) {
  const { t } = tt;
  return (
    <div className="cards">
      {rows.map((r) => (
        <div className="card" key={r.mint}>
          <div className="top">
            <span><TokenCell ticker={r.ticker} name={r.name} mint={r.mint} poolAddress={r.poolAddress} /><Flags r={r} t={t} /></span>
            <VerdictCell r={r} tt={tt} />
          </div>
          <div className="line"><span>{t("board.col.perShare")}</span><b><PerShare r={r} t={t} /></b></div>
          <div className="line"><span>{t("board.col.ref")}</span><b>{r.reference ? usd(r.reference.price) : "—"}</b></div>
          <div className="line"><span>{t("board.col.vs")}</span><b><VsCell r={r} t={t} /></b></div>
          <div className="line"><span>{t("board.col.within")}</span><span><Within r={r} t={t} /><Spark points={r.spark} /></span></div>
          <div className="line"><span>{t("board.col.liq")}</span><b><Liq value={r.reserveUsd} cg={r.cgReserveUsd} state={r.liquidityState} /></b></div>
          <div className="line"><span>{t("board.col.check")}</span><Link href={`/check?token=${encodeURIComponent(r.ticker)}`}>{t("board.check")}</Link></div>
        </div>
      ))}
    </div>
  );
}

function Stat({ k, v, n }: { k: string; v: string; n: string }) {
  return (
    <div className="stat">
      <div className="k">{k}</div>
      <div className={v.length > 16 ? "v long" : "v"}>{v}</div>
      <div className="n">{n}</div>
    </div>
  );
}

/** 要約カード 4 枚。値はすべて API の実際の値から作る */
function Summary({ board, now, tt }: { board: Board; now: number | null; tt: T }) {
  const { t, d } = tt;
  const rows = board.rows;
  const lp = liquidityProgress(rows);
  // 参照に使った市場の数: 各行の内訳の数のうち最も多いもの（ふつうは REF_TOP_N）
  const counts = rows.map((r) => r.reference?.components.length ?? 0).filter((n) => n > 0);
  const venues = counts.length ? Math.max(...counts) : REF_TOP_N;
  const mi = now === null ? null : marketInfo(now);
  return (
    <div className="cards-row" aria-label="Summary">
      <Stat k={t("board.card.tokens")} v={String(rows.length)} n={t("board.card.tokens.n", { min: `$${MIN_RESERVE_USD / 1000}k` })} />
      <Stat k={t("board.card.ref")} v={t(venues === 1 ? "board.card.ref.v1" : "board.card.ref.v", { n: venues })} n={t("board.card.ref.n", { min: REF_FRESH_MIN })} />
      {/* まだ読んでいない行がある間は、結論（空のプールは無い、など）を書かない */}
      <Stat
        k={t("board.card.liq")}
        v={lp.verifying ? t("board.card.liq.verifying", { n: lp.done, m: lp.total }) : t("board.card.liq.v", { n: lp.verified, m: lp.total })}
        n={lp.verifying ? t("board.card.liq.reading") : lp.empty > 0 ? t("board.card.liq.n", { k: lp.empty }) : t("board.card.liq.n0")}
      />
      <Stat
        k={t("board.card.mkt")}
        v={mi ? d(mi.label) : "…"}
        n={(mi?.opensInMin != null ? `${t("board.card.mkt.opens", { d: durationLabel(mi.opensInMin) })} · ` : "") + t("board.card.mkt.n")}
      />
    </div>
  );
}

export default function Page() {
  const tt = useT();
  const { t } = tt;
  const [board, setBoard] = useState<Board | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch("/api/board", { cache: "no-store" });
        const j = await res.json();
        if (!alive) return;
        const n = limitNotice(res.status, j, res.headers.get("retry-after"));
        if (n) setNotice(n); // 直前の一覧はそのまま残す（次の更新で戻る）
        else if (!res.ok) setErr(j.error ?? `HTTP ${res.status}`);
        else {
          setBoard(j);
          setErr(null);
          setNotice(null);
          setNow(Date.now());
        }
      } catch (e) {
        if (alive) setErr((e as Error).message);
      }
    };
    load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), 60_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const sum = board ? summarizeChecking(board.rows) : null;
  const shown = useMemo(() => {
    if (!board) return [];
    const needle = q.trim().toLowerCase();
    return ordered(board.rows).filter((r) => (filter === "all" || (filter === "checking" ? isChecking(r) : !isChecking(r) && labelOf(r) === filter)) && (!needle || r.ticker.toLowerCase().includes(needle) || (r.name ?? "").toLowerCase().includes(needle)));
  }, [board, filter, q]);
  const count = (id: Filter) => (!sum ? 0 : id === "all" ? sum.total : id === "checking" ? sum.checking : id === "In line" ? sum.inLine : id === "Premium" ? sum.premium : id === "Discount" ? sum.discount : id === "Watching" ? sum.watching : id === "Differ" ? sum.differ : sum.notComparable);
  const ex = board ? introParts(board.rows) : null;
  return (
    <main>
      <h1>{t("board.title")}</h1>
      <p className="lead">{t("board.sub")}</p>
      {notice && <p className="warn">{tt.d(notice)}</p>}
      {err && <p className="bad">{t("common.failed", { e: tt.d(err) })}</p>}
      {!board && !err && <p className="dim">{t("board.loading")}</p>}
      {board && sum && (
        <>
          <Summary board={board} now={now} tt={tt} />
          {board.stale && <p className="warn">{t("board.stale", { t: hhmm(board.asOf) })}</p>}
          {board.warnings.map((w) => <p className="warn" key={w}>{tt.d(w)}</p>)}
          {board.comparedAt && <p className="notes" data-testid="compared-at">{t("common.comparedAt", { t: hhmm(board.comparedAt.atSec), n: board.comparedAt.agoMin })}</p>}
          {board.lag && <p className="warn">{t("lag.banner", { n: board.lag.ageMin })}</p>}
          <EpisodeBand stats={board.episodeStats} />

          <div className="filters" role="group" aria-label={t("board.filter")}>
            {[...FILTERS, ...(sum.checking > 0 ? [{ id: "checking" as Filter, key: "board.f.checking" as Key }] : [])].map((f) => (
              <button key={f.id} type="button" className="pill" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                {t(f.key)} <span className="dim" style={{ color: "inherit", opacity: 0.75 }}>{count(f.id)}</span>
              </button>
            ))}
            <span className="spacer" />
            <label className="search">
              {t("board.search")}
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("board.search.ph")} />
            </label>
          </div>

          {shown.length > 0 ? (
            <>
              <BoardTable rows={shown} tt={tt} />
              <Cards rows={shown} tt={tt} />
            </>
          ) : (
            <p className="dim">{t("board.empty")}</p>
          )}
          <p className="notes">{t("board.explain")} · {t("common.updated", { t: hhmm(board.asOf) })}</p>

          <div className="intro" style={{ marginTop: "var(--s4)" }}>
            <p className="sub">
              {ex ? t("board.intro.example", { t: ex.ticker, raw: ex.raw, dir: t(ex.above ? "board.intro.above" : "board.intro.below"), gap: ex.gap, band: ex.band }) : t("board.intro.none")} {t("board.intro.second")}
            </p>
          </div>

          {board.notListed.length > 0 && (
            <details className="not-listed">
              <summary>{t("board.notListed", { n: board.notListed.length, m: board.ledgerCount })}</summary>
              <ul>{board.notListed.map((n) => <li key={n.ticker + n.reason}>{n.ticker}: {tt.d(n.reason)}</li>)}</ul>
            </details>
          )}
          <p className="more">
            {t("board.more")} <Link href="/method">{t("nav.method")}</Link>. {t("common.notAdvice")}
          </p>
        </>
      )}
    </main>
  );
}
