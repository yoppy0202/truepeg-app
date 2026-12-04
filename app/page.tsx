"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { VerdictChip } from "@/app/chip";
import { Liq } from "@/app/liq";
import { PoolLink } from "@/app/poolLink";
import { Footer, Nav } from "@/app/nav";
import { Term } from "@/app/tip";
import { gapCells, labelOf, splitRows, summarize } from "@/lib/boardView";
import { limitNotice } from "@/lib/limitNotice";
import { ageLabel, durationLabel, hhmm, pctAbs, pctRange, usd } from "@/lib/format";
import { MIN_BAND_BPS } from "@/lib/params";
import { INTRO_HEADING, INTRO_SECOND, introExample } from "@/lib/intro";
import { marketInfo } from "@/lib/fairvalue";
import { QUOTE_NOTE_IN_LINE } from "@/lib/quoteNotes";
import type { Board, BoardRow } from "@/lib/types";

function remaining(sec: number): string {
  return sec <= 0 ? "any moment" : `in ${durationLabel(sec / 60)}`;
}

function Flags({ r }: { r: BoardRow }) {
  return (
    <>
      {r.liquidityState === "empty" && <span className="badge alert" title="Onchain liquidity is under 10% of the displayed figure. The pool holds almost nothing.">Empty pool</span>}
      {r.thin && r.liquidityState !== "empty" && <span className="badge" title="Under $50k in the main pool. Prices here move easily and may not be tradable at size.">Low liquidity</span>}
      {r.old && <span className="badge" title="Few recent trades: the pool price may be out of date. The price shown is the last trade, not a live quote.">Stale price</span>}
      {r.stalePoolPrice && <span className="badge" title={QUOTE_NOTE_IN_LINE}>Stale pool price</span>}
      {r.unreliable && <span className="badge alert" title="The pool's price per share is 20% or more away from the reference price.">Unreliable pool price</span>}
    </>
  );
}

function PerShare({ r }: { r: BoardRow }) {
  if (r.thinPool) return <span className="dim">liquidity too low</span>;
  // 比較できない行の価格は、薄い色で出す（読み取る数字として強調しない）
  return <span className={labelOf(r) === "Not comparable" ? "price-dim" : undefined}>{usd(r.perShare)}</span>;
}

function VerdictCell({ r }: { r: BoardRow }) {
  const label = labelOf(r);
  const { premium } = gapCells(r);
  const tip =
    label === "Not comparable"
      ? (r.why ?? undefined)
      : `Confidence ${pctRange(r.bandBps)} = max(${pctAbs(MIN_BAND_BPS)}, spread across exchanges) ${pctRange(r.exchangeBps)} + quote age effect ${pctRange(r.timeBps)}`;
  return (
    <span className={r.quote?.state === "unconfirmed" ? "verdict weak" : "verdict"} title={tip}>
      <VerdictChip label={label} />
      {label !== "Not comparable" && <span>{premium}</span>}
      {r.quote?.state === "pending" && <span className="badge" title="Checking this verdict against a $1,000 Jupiter quote. It fills in shortly.">checking…</span>}
      {(r.quote?.state === "confirmed" || r.quote?.state === "in-line") && <span className="badge" title={r.quote.state === "in-line" ? QUOTE_NOTE_IN_LINE : "Confirmed by a $1,000 Jupiter quote (Sell and Buy), not only the pool price. The % is the quote midpoint against the reference."}>quote-checked</span>}
      {r.quote?.state === "unconfirmed" && <span className="badge" title="A $1,000 Jupiter quote could not confirm this verdict (no route, busy, or the quote points the other way).">unconfirmed</span>}
    </span>
  );
}

function Head({ why }: { why?: boolean }) {
  return (
    <thead>
      <tr>
        <th>Token</th>
        <th><Term t="Price per share" /></th>
        <th><Term t="Reference price">Reference price ± confidence</Term></th>
        <th><Term t="Premium / Discount" /></th>
        <th><Term t="Without multiplier" /></th>
        <th><Term t="Multiplier" /></th>
        <th><Term t="Next multiplier" /></th>
        <th><Term t="Liquidity" /></th>
        <th><Term t="Quote age" /></th>
        {why && <th style={{ textAlign: "left" }}>Why</th>}
      </tr>
    </thead>
  );
}

function Row({ r, why }: { r: BoardRow; why?: boolean }) {
  const m = r.multiplier;
  const { without } = gapCells(r);
  return (
    <tr>
      <td title={r.mint}>
        <Link href={`/token/${encodeURIComponent(r.ticker)}`}><strong>{r.ticker}</strong></Link> <PoolLink address={r.poolAddress}><span className="sr-only">pool</span></PoolLink>
        <Flags r={r} />
      </td>
      <td><PerShare r={r} /></td>
      <td>
        {r.reference ? (
          <>
            {usd(r.reference.price)} <span className="dim" title={r.timeBps === null ? "quote age effect unknown" : undefined}>{pctRange(r.bandBps)}</span>
          </>
        ) : (
          <span className="dim">{r.why === "reference temporarily unavailable" ? "unavailable" : "no reference"}</span>
        )}
      </td>
      <td><VerdictCell r={r} /></td>
      <td className="weak" title="The gap you would see if the multiplier were ignored, as many trackers do.">{without}</td>
      <td>{m ? m.effective.toFixed(5) : <span className="dim">—</span>}</td>
      <td>
        {m?.pending && m.next ? <span className="warn">{m.next.toFixed(5)} ({remaining(r.secondsToChange ?? 0)})</span> : <span className="dim">—</span>}
      </td>
      <td><Liq value={r.reserveUsd} cg={r.cgReserveUsd} state={r.liquidityState} /></td>
      <td className="dim">{ageLabel(r.refAgeSec)}</td>
      {why && <td className="wrap dim">{r.why ?? "—"}</td>}
    </tr>
  );
}

function BoardTable({ rows, why }: { rows: BoardRow[]; why?: boolean }) {
  return (
    <div className={why ? "table-wrap board" : "table-wrap board fit"}>
      <table>
        <Head why={why} />
        <tbody>{rows.map((r) => <Row key={r.mint} r={r} why={why} />)}</tbody>
      </table>
    </div>
  );
}

/** 狭い画面用: 1 銘柄 1 枚（Token・Price per share・判定と値・Liquidity） */
function Cards({ rows }: { rows: BoardRow[] }) {
  return (
    <div className="cards">
      {rows.map((r) => (
        <div className="card" key={r.mint}>
          <div className="top">
            <span>
              <Link href={`/token/${encodeURIComponent(r.ticker)}`}><strong>{r.ticker}</strong></Link> <PoolLink address={r.poolAddress}><span className="sr-only">pool</span></PoolLink>
              <Flags r={r} />
            </span>
            <VerdictCell r={r} />
          </div>
          <div className="line"><span>Price per share</span><b><PerShare r={r} /></b></div>
          <div className="line"><span>Reference price</span><b>{r.reference ? <>{usd(r.reference.price)} <span className="dim">{pctRange(r.bandBps)}</span></> : "—"}</b></div>
          <div className="line"><span>Liquidity</span><b><Liq value={r.reserveUsd} cg={r.cgReserveUsd} state={r.liquidityState} /></b></div>
        </div>
      ))}
    </div>
  );
}

function Intro({ board }: { board: Board | null }) {
  const example = board ? introExample(board.rows) : null;
  return (
    <div className="intro">
      <p>{example ?? (board ? "No live example is available right now (see the notice below)." : "Loading a live example…")}</p>
      <p>{INTRO_SECOND}</p>
    </div>
  );
}

export default function Page() {
  const [board, setBoard] = useState<Board | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);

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
    const t = setInterval(() => document.visibilityState === "visible" && load(), 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const mi = now === null ? null : marketInfo(now);
  const split = board ? splitRows(board.rows) : null;
  const sum = board ? summarize(board.rows) : null;
  return (
    <main>
      <Nav />
      <h1>{INTRO_HEADING}</h1>
      <Intro board={board} />
      {notice && <p className="warn">{notice}</p>}
      {err && <p className="bad">Failed to load: {err}</p>}
      {!board && !err && <p className="dim">Loading… (the first load discovers tokens and can take a few seconds)</p>}
      {board && split && sum && (
        <>
          <div className="band" aria-label="Summary">
            <span><b>{sum.total}</b> tokens</span>
            <span className="sep">·</span>
            <span><b>{sum.premium}</b> at a premium</span>
            <span className="sep">·</span>
            <span><b>{sum.discount}</b> at a discount</span>
            <span className="sep">·</span>
            <span><b>{sum.inLine}</b> in line</span>
            <span className="sep">·</span>
            <span><b>{sum.notComparable}</b> not comparable</span>
            <span className="sep">·</span>
            <span>{mi ? mi.label : "…"}{mi?.opensInMin != null && <>, opens in {durationLabel(mi.opensInMin)}</>}</span>
            <span className="sep">·</span>
            <span>Updated {hhmm(board.asOf)} UTC</span>
          </div>
          {board.stale && <p className="warn">Refresh failed; showing the {hhmm(board.asOf)} UTC data</p>}
          {board.warnings.map((w) => <p className="warn" key={w}>{w}</p>)}

          {split.comparable.length > 0 && (
            <>
              <BoardTable rows={split.comparable} />
              <Cards rows={split.comparable} />
            </>
          )}

          {split.notComparable.length > 0 && (
            <details className="fold" open={split.comparable.length === 0}>
              <summary>
                Not comparable ({split.notComparable.length}) <span className="dim">· no reference, low liquidity or stale price; nothing is estimated for these</span>
              </summary>
              <BoardTable rows={split.notComparable} why />
              <Cards rows={split.notComparable} />
            </details>
          )}

          {board.notListed.length > 0 && (
            <details className="not-listed">
              <summary>Not listed: {board.notListed.length} of {board.ledgerCount} xStocks in CoinGecko&apos;s RWA list have no USD pool with $10k+ liquidity (click to expand)</summary>
              <ul>{board.notListed.map((n) => <li key={n.ticker + n.reason}>{n.ticker}: {n.reason}</li>)}</ul>
            </details>
          )}
          <p className="more">
            How the reference price, the confidence range and the verdicts are worked out: <Link href="/method">How it works</Link>. Not financial advice.
          </p>
        </>
      )}
      <Footer />
    </main>
  );
}
