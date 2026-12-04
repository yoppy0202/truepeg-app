"use client";

import { use, useEffect, useState } from "react";
import { QUOTE_NOTE_IN_LINE } from "@/lib/quoteNotes";
import { Liq } from "@/app/liq";
import { CopyAddress, PoolLink } from "@/app/poolLink";
import { dexName, displayPoolName } from "@/lib/poolLinks";
import { Footer, Nav } from "@/app/nav";
import { Term } from "@/app/tip";
import { verdictLabel } from "@/lib/band";
import { ageLabel, hhmm, lastTradeLabel, pct, pctAbs, pctRange, usd } from "@/lib/format";
import { limitNotice } from "@/lib/limitNotice";
import { NO_ROUTE_TEXT, UNAVAILABLE_TEXT } from "@/lib/quoteRow";
import { MIN_BAND_BPS } from "@/lib/params";
import type { SellQuote } from "@/lib/jupiter";
import type { TokenDetail } from "@/lib/detail";

function Quote({ label, q, note, ref0 }: { label: string; q: SellQuote | null; note: string | null; ref0: number | null }) {
  return (
    <tr>
      <td>{label}</td>
      {q ? (
        <>
          <td>{usd(q.received)}</td>
          <td>{q.shares.toFixed(4)} sh</td>
          <td>{usd(q.receivedPerShare)}</td>
          <td className={q.diffVsRefBps !== null && q.diffVsRefBps < 0 ? "bad" : ""}>{ref0 ? pct(q.diffVsRefBps) : "—"}</td>
        </>
      ) : (
        <td colSpan={4} className="dim">{note === "insufficient liquidity" ? NO_ROUTE_TEXT : UNAVAILABLE_TEXT}</td>
      )}
    </tr>
  );
}

export default function TokenPage({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = use(params);
  const [d, setD] = useState<TokenDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    fetch(`/api/token/${encodeURIComponent(ticker)}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json();
        if (!alive) return;
        const n = limitNotice(r.status, j, r.headers.get("retry-after"));
        if (n) setNotice(n); // 直前の結果があれば残す
        else if (r.status === 404) setMissing(j.error ?? "This token is not tracked on TruePeg.");
        else if (!r.ok) setErr(j.error ?? `HTTP ${r.status}`);
        else {
          setD(j);
          setNotice(null);
        }
      })
      .catch((e) => alive && setErr((e as Error).message));
    return () => {
      alive = false;
    };
  }, [ticker, attempt]);

  const ref = d?.reference ?? null;
  const m = d?.multiplier ?? null;
  return (
    <main>
      <Nav />
      <h1>{decodeURIComponent(ticker)}</h1>
      {notice && (
        <p className="warn">
          {notice} <button onClick={() => setAttempt((n) => n + 1)}>Try again</button>
        </p>
      )}
      {missing && (
        <p className="warn">
          {missing} <a href="/">Back to the Board</a>
        </p>
      )}
      {err && <p className="bad">Failed to load: {err}</p>}
      {!d && !err && !notice && !missing && <p className="dim">Loading… (sell quotes take a few seconds)</p>}
      {d && (
        <>
          <p className="sub" title={d.mint}>
            mint {d.mint.slice(0, 8)}…{d.mint.slice(-6)} · Updated {hhmm(d.asOf)} UTC{d.stale && " (refresh failed; showing the last data)"} · <a href={`/check?token=${encodeURIComponent(d.ticker)}&side=sell&amount=10000`}>Check a trade</a>
          </p>

          <h2><Term t="Multiplier" /></h2>
          <p>
            Current multiplier <strong>{m ? m.effective.toFixed(5) : "—"}</strong>
            {m?.pending && m.next && (
              <span className="warn"> · <Term t="Next multiplier" /> {m.next.toFixed(5)}, effective {new Date(m.effectiveAt * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC</span>
            )}
            {m && !m.pending && <span className="dim"> · next multiplier: none</span>}
          </p>

          <h2><Term t="Premium / Discount" /></h2>
          {d.refUnavailable ? (
            <p className="warn">Reference prices are temporarily unavailable. Pool data is shown without a verdict.</p>
          ) : d.judgement ? (
            <p>
              <strong>{verdictLabel(d.judgement.verdict, d.deviationBps)}</strong>
              {d.deviationBps !== null && <> · {pct(d.deviationBps)} vs the reference price</>}
              {d.judgement.why && <span className="dim"> · {d.judgement.why}</span>}
              <br />
              <span className="dim">
                <Term t="Confidence" /> {pctRange(d.judgement.bandBps)} = max({pctAbs(MIN_BAND_BPS)}, spread across exchanges) {d.judgement.exchangeBps === null ? "—" : pctRange(d.judgement.exchangeBps)} + quote age effect {d.judgement.timeBps === null ? "unknown" : pctRange(d.judgement.timeBps)}.
                Quote age {ageLabel(ref?.ageSec)} · last trade in the main pool: {lastTradeLabel(d.mainLastTrade as never)}.
              </span>
            </p>
          ) : (
            <p className="dim">Not comparable</p>
          )}

          {d.executable && (
            <p>
              <strong>Executable price ($1,000 quote)</strong>: Sell {usd(d.executable.sell)} · Buy {usd(d.executable.buy)} per share
              {d.executable.midDeviationBps !== null && <> · midpoint {pct(d.executable.midDeviationBps)} vs the reference</>}
              <br />
              <span className="dim">
                Reference {ref ? usd(ref.price) : "—"} · pool price {ref && d.poolDeviationBps !== null ? usd(ref.price * (1 + d.poolDeviationBps / 1e4)) : "—"} per share{d.poolDeviationBps !== null && <> ({pct(d.poolDeviationBps)} vs the reference)</>}.
                {d.quoteCheck?.state === "in-line" && <> {QUOTE_NOTE_IN_LINE}</>}
                {d.quoteCheck?.state === "confirmed" && <> Confirmed by quote: the % above is the quote midpoint against the reference, not the pool price.</>}
                {d.quoteCheck?.state === "unconfirmed" && <> Unconfirmed: the quotes could not confirm the pool-price gap.</>}
              </span>
            </p>
          )}

          <h2>Pools</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Pool</th><th>Address</th><th>DEX</th><th>Price (per token)</th><th><Term t="Price per share" /></th><th><Term t="Liquidity" /></th><th>24h volume</th><th><Term t="Txn (1h)" /></th></tr>
              </thead>
              <tbody>
                {d.pools.map((p) => (
                  <tr key={p.address} className={p.counted ? "" : "dim"}>
                    <td><PoolLink address={p.address}>{displayPoolName(p.name, d.mint)}</PoolLink></td>
                    <td><CopyAddress address={p.address} /></td>
                    <td>{dexName(p.dex)}</td>
                    <td>{usd(p.price)}</td>
                    <td>{usd(p.perShare)}</td>
                    <td><Liq value={p.reserve} cg={p.cgReserve} state={p.liquidityState} /></td>
                    <td>{usd(p.vol24, 0)}</td>
                    <td>{p.tradesH1 ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="notes">
            {d.poolSpread
              ? `Price spread across pools (${d.poolSpread.n} active pools with $10k+ liquidity, per share): highest − lowest = ${usd(d.poolSpread.usd)} (${pct(d.poolSpread.bps)})`
              : "Price spread across pools: no comparable pools (needs 2 or more pools with $10k+ liquidity and a trade in the last hour)"}
            . Greyed rows are excluded: under $10k of liquidity, or no trade in the last hour. Up to 20 pools, largest liquidity first.
          </p>

          <h2>Reference price sources</h2>
          {ref ? (
            <>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Market</th><th>Price</th><th>24h volume</th><th><Term t="Quote age" /></th></tr></thead>
                  <tbody>
                    {ref.components.map((c) => (
                      <tr key={c.market}><td>{c.market}</td><td>{usd(c.price)}</td><td>{usd(c.volume24h, 0)}</td><td>{c.ageSec}s</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="notes">
                Median {usd(ref.price)} · min {usd(ref.min)} · max {usd(ref.max)} · spread across exchanges {pctRange(ref.bandBps)} ·{" "}
                <strong>quote age {ageLabel(ref.ageSec)}</strong> (median of the five). CoinGecko republishes each futures row about every 10 minutes, so the reference lags the live pool price.
                Top 5 by volume of {ref.nFresh} perpetual markets that traded in the last 15 minutes.
              </p>
            </>
          ) : (
            <p className="dim">No reference (no perpetual market traded in the last 15 minutes)</p>
          )}

          <h2>Sell quote (via Jupiter)</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Size</th><th>You receive</th><th>Shares</th><th><Term t="Price per share" /></th><th><Term t="vs reference price" /></th></tr></thead>
              <tbody>
                <Quote label="$1,000" q={d.quotes.sell1k} note={d.quotes.notes.sell1k} ref0={ref?.price ?? null} />
                <Quote label="$10,000" q={d.quotes.sell10k} note={d.quotes.notes.sell10k} ref0={ref?.price ?? null} />
              </tbody>
            </table>
          </div>
          <p className="notes">A quote is a reference value at the moment of the request, not a guaranteed fill. Not financial advice. For another size or a buy quote, use Check a trade.</p>
        </>
      )}
      <Footer />
    </main>
  );
}
