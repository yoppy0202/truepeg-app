"use client";

import { useEffect, useState } from "react";
import { Footer, Nav } from "@/app/nav";
import { Term } from "@/app/tip";
import { verdictLabel } from "@/lib/band";
import { CALENDAR_VERIFIED_THROUGH, marketInfo } from "@/lib/fairvalue";
import { ageLabel, durationLabel, hhmm, lastTradeLabel, pct, pctRange, usd } from "@/lib/format";
import { INTRO_HEADING, INTRO_SECOND, introExample } from "@/lib/intro";
import type { Board, BoardRow } from "@/lib/types";

function Verdict({ r }: { r: BoardRow }) {
  const label = verdictLabel(r.verdict, r.deviationBps);
  if (label === "Not comparable")
    return (
      <span className="dim" title={r.why ?? undefined}>
        Not comparable{r.deviationBps !== null && <> {pct(r.deviationBps)}</>}
      </span>
    );
  const tip = `Confidence ${pctRange(r.bandBps)} = max(0.10%, spread across exchanges) ${pctRange(r.exchangeBps)} + quote age effect ${pctRange(r.timeBps)}; last trade in the pool ${lastTradeLabel(r.poolLastTrade)}`;
  if (label === "In line")
    return (
      <span className="dim" title={tip}>
        In line {pct(r.deviationBps)}
      </span>
    );
  return (
    <span className={label === "Premium" ? "warn" : "bad"} title={tip}>
      {label} {pct(r.deviationBps)}
    </span>
  );
}

function remaining(sec: number): string {
  return sec <= 0 ? "any moment" : `in ${durationLabel(sec / 60)}`;
}

function Row({ r }: { r: BoardRow }) {
  const m = r.multiplier;
  return (
    <tr>
      <td title={r.mint}>
        <a href={`/token/${encodeURIComponent(r.ticker)}`}><strong>{r.ticker}</strong></a>
        {r.thin && <span className="badge" title="Under $50k in the main pool. Prices here move easily and may not be tradable at size."> Low liquidity</span>}
        {r.old && <span className="badge" title="No trade in the last hour. The price shown is the last trade, not a live quote."> Stale price</span>}
      </td>
      <td>{r.thinPool ? <span className="dim">liquidity too low</span> : usd(r.perShare)}</td>
      <td>
        {r.reference ? (
          <>
            {usd(r.reference.price)} <span className="dim" title={r.timeBps === null ? "quote age effect unknown" : undefined}>{pctRange(r.bandBps)}</span>
          </>
        ) : (
          <span className="dim">no reference</span>
        )}
      </td>
      <td className="dim">{ageLabel(r.refAgeSec)}</td>
      <td><Verdict r={r} /></td>
      <td className="dim" title="The gap you would see if the multiplier were ignored, as many trackers do.">{r.reference ? pct(r.rawDeviationBps) : "—"}</td>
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
      <p>{example ?? "Loading a live example…"}</p>
      <p>{INTRO_SECOND}</p>
    </div>
  );
}

export default function Page() {
  const [board, setBoard] = useState<Board | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);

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
  return (
    <main>
      <Nav />
      <h1>{INTRO_HEADING}</h1>
      <Intro board={board} />
      {err && <p className="bad">Failed to load: {err}</p>}
      {!board && !err && <p className="dim">Loading… (the first load discovers tokens and can take a few seconds)</p>}
      {board && (
        <>
          <div className="meta">
            <span><Term t="Market hours" />: <span className="badge">{mi ? mi.label : "…"}</span>{mi?.opensInMin != null && <> · opens in {durationLabel(mi.opensInMin)}</>}</span>
            <span><Term t="Updated">Updated {hhmm(board.asOf)} UTC</Term></span>
            {board.stale && <span className="warn">Refresh failed; showing the {hhmm(board.asOf)} UTC data</span>}
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Token</th>
                  <th><Term t="Price per share" /></th>
                  <th><Term t="Reference price">Reference price ± confidence</Term></th>
                  <th><Term t="Quote age" /></th>
                  <th><Term t="Premium / Discount" /></th>
                  <th><Term t="Without multiplier" /></th>
                  <th><Term t="Multiplier" /></th>
                  <th><Term t="Next multiplier" /></th>
                  <th><Term t="Liquidity" /></th>
                </tr>
              </thead>
              <tbody>{board.rows.map((r) => <Row key={r.mint} r={r} />)}</tbody>
            </table>
          </div>
          {board.notListed.length > 0 && (
            <details className="not-listed">
              <summary>Not listed: {board.notListed.length} of {board.ledgerCount} xStocks in CoinGecko&apos;s RWA list have no USD pool with $10k+ liquidity (click to expand)</summary>
              <ul>{board.notListed.map((n) => <li key={n.ticker + n.reason}>{n.ticker}: {n.reason}</li>)}</ul>
            </details>
          )}
          {board.warnings.length > 0 && <p className="notes">Notes: {board.warnings.join(" / ")}</p>}
          <p className="notes">
            Tokens come from CoinGecko&apos;s RWA list (issuer xStocks, Solana mint starting with Xs) and are shown when they have a USD pool with $10k+ liquidity.
            Reference price = median of the five most-traded perpetual futures that traded in the last 15 minutes. CoinGecko republishes each futures row about every 10 minutes, so the reference is up to about 10 minutes old (quote age = median seconds since those markets last traded).
          </p>
          <p className="notes">
            Confidence = max(0.10%, spread across those five markets) + the pool&apos;s own price move over the quote age (5, 15 or 30 minutes), plus the same for the pool&apos;s last trade if it was not within 5 minutes.
            In line = the gap is smaller than the confidence range, so it may not be real. Premium / Discount = outside it. Not comparable = no reference, quote age effect unknown, low liquidity (under $50k) or stale price (no trade in the last hour); nothing is estimated for these.
            Futures are not the spot fair price of a stock. Not financial advice.
          </p>
          <p className="notes">
            US market hours: holidays and early closes follow NYSE&apos;s official calendar (nyse.com/trade/hours-calendars), checked through {CALENDAR_VERIFIED_THROUGH}; later dates use weekday and clock only.
            On early-close days NYSE American/Arca/National/Texas late sessions end at 5:00 pm ET; Nasdaq&apos;s extended hours on those days are unconfirmed.
          </p>
        </>
      )}
      <Footer />
    </main>
  );
}
