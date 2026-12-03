"use client";

import { useEffect, useState } from "react";
import { Footer, Nav } from "@/app/nav";
import { CALENDAR_VERIFIED_THROUGH } from "@/lib/fairvalue";
import { ageLabel, bps, hhmm, lastTradeLabel, usd } from "@/lib/format";
import { introExample } from "@/lib/intro";
import type { Board, BoardRow } from "@/lib/types";

const STATE_LABEL = { regular: "Regular hours", extended: "Extended hours", closed: "Closed" } as const;

function remaining(sec: number): string {
  if (sec <= 0) return "any moment";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h >= 24 ? `in ${Math.floor(h / 24)}d ${h % 24}h` : h > 0 ? `in ${h}h ${m}m` : `in ${m}m`;
}

function Deviation({ r }: { r: BoardRow }) {
  if (r.verdict === "not comparable")
    return (
      <span className="dim" title={r.why ?? undefined}>
        not comparable{r.deviationBps !== null && <> {bps(r.deviationBps)}</>}
      </span>
    );
  const tip = `Error band ±${Math.round(r.bandBps ?? 0)} bps = max(10, exchange spread) ${Math.round(r.exchangeBps ?? 0)} + time gap ${Math.round(r.timeBps ?? 0)}; last trade in the pool ${lastTradeLabel(r.poolLastTrade)}`;
  if (r.verdict === "in band")
    return (
      <span className="dim" title={tip}>
        in band {bps(r.deviationBps)}
      </span>
    );
  return <span className={(r.deviationBps ?? 0) > 0 ? "warn" : "bad"} title={tip}>outside band {bps(r.deviationBps)}</span>;
}

function Row({ r }: { r: BoardRow }) {
  const m = r.multiplier;
  return (
    <tr>
      <td title={r.mint}>
        <a href={`/token/${encodeURIComponent(r.ticker)}`}><strong>{r.ticker}</strong></a>
        {r.thin && <span className="badge" title="Reserves of the pool used are under $50k (last-trade price)"> thin</span>}
        {r.old && <span className="badge" title="No trades in the last hour (stale price)"> stale</span>}
      </td>
      <td>{r.thinPool ? <span className="dim">reserves too low</span> : usd(r.perShare)}</td>
      <td>
        {r.reference ? (
          <>
            {usd(r.reference.price)} <span className="dim" title={r.timeBps === null ? "time gap unknown" : undefined}>{r.bandBps === null ? "± ?" : `± ${Math.round(r.bandBps)} bps`}</span>
          </>
        ) : (
          <span className="dim">no reference</span>
        )}
      </td>
      <td className="dim">{ageLabel(r.refAgeSec)}</td>
      <td><Deviation r={r} /></td>
      <td className="dim" title="Deviation of the raw pool price (multiplier not applied)">{r.reference ? bps(r.rawDeviationBps) : "—"}</td>
      <td>{m ? m.effective.toFixed(5) : <span className="dim">—</span>}</td>
      <td>
        {m?.pending && m.next ? (
          <span className="warn">{m.next.toFixed(5)} ({remaining(r.secondsToChange ?? 0)})</span>
        ) : (
          <span className="dim">—</span>
        )}
      </td>
      <td>{r.reserveUsd === null ? "—" : usd(r.reserveUsd, 0)}</td>
    </tr>
  );
}

function Intro({ board }: { board: Board | null }) {
  const example = board ? introExample(board.rows) : null;
  return (
    <div className="intro">
      <p>
        The same tokenized stock can show different prices on different sites because (1) its token amount is scaled by an on-chain multiplier (dividends, splits),
        (2) US markets are closed for most of the week, so &quot;reference&quot; prices are often stale closes, and (3) look-alike tokens share the same name.
      </p>
      <p>
        TruePeg divides each pool price by the effective on-chain multiplier, compares it with 24/7 perpetual futures, and shows an error band; only genuine xStocks mints are used.
      </p>
      <p>{example ?? "Loading a live example…"}</p>
    </div>
  );
}

export default function Page() {
  const [board, setBoard] = useState<Board | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch("/api/board", { cache: "no-store" });
        const j = await res.json();
        if (!alive) return;
        if (!res.ok) setErr(j.error ?? `HTTP ${res.status}`);
        else {
          setBoard(j);
          setErr(null);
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

  return (
    <main>
      <Nav />
      <h1>Board</h1>
      <Intro board={board} />
      {err && <p className="bad">Failed to load: {err}</p>}
      {!board && !err && <p className="dim">Loading… (the first load discovers tickers and can take a few seconds)</p>}
      {board && (
        <>
          <div className="meta">
            <span>US market: <span className="badge">{STATE_LABEL[board.marketState]}</span></span>
            <span>Prices and futures as of {hhmm(board.asOf)} UTC (one snapshot)</span>
            {board.stale && <span className="warn">Refresh failed; showing the {hhmm(board.asOf)} UTC snapshot</span>}
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Ticker</th>
                  <th>Per share (corrected)</th>
                  <th>Reference (futures median) ± band</th>
                  <th>Reference age</th>
                  <th>Deviation</th>
                  <th>Before correction</th>
                  <th>Multiplier</th>
                  <th>Scheduled change</th>
                  <th>Largest pool reserves</th>
                </tr>
              </thead>
              <tbody>{board.rows.map((r) => <Row key={r.mint} r={r} />)}</tbody>
            </table>
          </div>
          {board.notListed.length > 0 && (
            <details className="not-listed">
              <summary>Not listed: {board.notListed.length} of {board.ledgerCount} ledger xStocks have no USD pool with $10k+ reserves (click to expand)</summary>
              <ul>{board.notListed.map((n) => <li key={n.ticker + n.reason}>{n.ticker}: {n.reason}</li>)}</ul>
            </details>
          )}
          {board.warnings.length > 0 && <p className="notes">Notes: {board.warnings.join(" / ")}</p>}
          <p className="notes">
            Tickers come from the CoinGecko RWA ledger (issuer xStocks, Solana mint starting with Xs) that have a USD pool with $10k+ reserves.
            Reference = median of the top 5 perpetual-futures markets by volume that traded in the last 15 minutes. CoinGecko publishes each futures row as a copy about every 10 minutes, so the reference is up to about 10 minutes old (Reference age = median seconds since those markets last traded); the futures prices are from CoinGecko&apos;s copy, not live.
          </p>
          <p className="notes">
            Error band = max(10 bps, min–max across those 5 markets) + time gap. Time gap = the pool&apos;s price move over the shortest window (5, 15 or 30 min) that covers the reference age, plus, if the pool&apos;s last trade was not within 5 minutes, its move over that window.
            Verdict: <em>in band</em> = deviation inside the band; <em>outside band</em> = outside; <em>not comparable</em> = no reference, time gap unknown, thin pool (reserves under $50k) or stale pool (no trades in the last hour). Nothing is estimated for these. Not trading advice.
          </p>
          <p className="notes">
            US market state: holidays and early closes follow NYSE&apos;s official calendar (nyse.com/trade/hours-calendars), checked through {CALENDAR_VERIFIED_THROUGH}; later dates use weekday and clock only.
            On early-close days NYSE American/Arca/National/Texas late sessions end at 5:00 pm ET; Nasdaq&apos;s extended hours on those days are unconfirmed.
          </p>
        </>
      )}
      <Footer />
    </main>
  );
}
