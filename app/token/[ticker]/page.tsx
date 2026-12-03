"use client";

import { use, useEffect, useState } from "react";
import { Footer, Nav } from "@/app/nav";
import { ageLabel, bps, hhmm, lastTradeLabel, usd } from "@/lib/format";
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
          <td className={q.diffVsRefBps !== null && q.diffVsRefBps < 0 ? "bad" : ""}>{ref0 ? bps(q.diffVsRefBps) : "—"}</td>
        </>
      ) : (
        <td colSpan={4} className="dim">Quote unavailable{note ? ` (${note})` : ""}</td>
      )}
    </tr>
  );
}

export default function TokenPage({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = use(params);
  const [d, setD] = useState<TokenDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/token/${encodeURIComponent(ticker)}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json();
        if (!alive) return;
        if (!r.ok) setErr(j.error ?? `HTTP ${r.status}`);
        else setD(j);
      })
      .catch((e) => alive && setErr((e as Error).message));
    return () => {
      alive = false;
    };
  }, [ticker]);

  const ref = d?.reference ?? null;
  const m = d?.multiplier ?? null;
  return (
    <main>
      <Nav />
      <h1>{decodeURIComponent(ticker)}</h1>
      {err && <p className="bad">Failed to load: {err}</p>}
      {!d && !err && <p className="dim">Loading… (sell quotes take a few seconds)</p>}
      {d && (
        <>
          <p className="sub" title={d.mint}>
            mint {d.mint.slice(0, 8)}…{d.mint.slice(-6)} · prices and futures as of {hhmm(d.asOf)} UTC{d.stale && " (refresh failed; last snapshot)"}
          </p>

          <h2>Multiplier</h2>
          <p>
            Current multiplier <strong>{m ? m.effective.toFixed(5) : "—"}</strong>
            {m?.pending && m.next && (
              <span className="warn"> · next value {m.next.toFixed(5)}, effective {new Date(m.effectiveAt * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC</span>
            )}
            {m && !m.pending && <span className="dim"> · no change scheduled</span>}
          </p>

          <h2>Verdict</h2>
          {d.judgement ? (
            <p>
              <strong>{d.judgement.verdict}</strong>
              {d.deviationBps !== null && <> · deviation {bps(d.deviationBps)}</>}
              {d.judgement.why && <span className="dim"> · {d.judgement.why}</span>}
              <br />
              <span className="dim">
                Error band {d.judgement.bandBps === null ? "—" : `±${Math.round(d.judgement.bandBps)} bps`} = max(10, spread across exchanges){" "}
                {d.judgement.exchangeBps === null ? "—" : Math.round(d.judgement.exchangeBps)} + time gap {d.judgement.timeBps === null ? "unknown" : Math.round(d.judgement.timeBps)} bps.
                Reference age {ageLabel(ref?.ageSec)} · last trade in the main pool: {lastTradeLabel(d.mainLastTrade as never)}.
              </span>
            </p>
          ) : (
            <p className="dim">not comparable</p>
          )}

          <h2>Pools</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Pool</th><th>DEX</th><th>Price (raw token)</th><th>Per share</th><th>Reserves</th><th>24h volume</th><th>Trades, last hour</th></tr>
              </thead>
              <tbody>
                {d.pools.map((p) => (
                  <tr key={p.address} className={p.counted ? "" : "dim"}>
                    <td title={p.address}>{p.name}</td>
                    <td>{p.dex ?? "—"}</td>
                    <td>{usd(p.price)}</td>
                    <td>{usd(p.perShare)}</td>
                    <td>{usd(p.reserve, 0)}</td>
                    <td>{usd(p.vol24, 0)}</td>
                    <td>{p.tradesH1 ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="notes">
            {d.poolSpread
              ? `Spread between pools (${d.poolSpread.n} pools with $10k+ reserves and a trade in the last hour, per share): max − min = ${usd(d.poolSpread.usd)} (${bps(d.poolSpread.bps)})`
              : "Spread between pools: no comparable pools (needs 2 or more pools with $10k+ reserves and a trade in the last hour)"}
            . Greyed rows are excluded: under $10k of reserves, or no trade in the last hour (idle). Up to 20 pools, largest reserves first.
          </p>

          <h2>Futures used as the reference</h2>
          {ref ? (
            <>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Market</th><th>Price</th><th>24h volume</th><th>Since last trade</th></tr></thead>
                  <tbody>
                    {ref.components.map((c) => (
                      <tr key={c.market}><td>{c.market}</td><td>{usd(c.price)}</td><td>{usd(c.volume24h, 0)}</td><td>{c.ageSec}s</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="notes">
                Median {usd(ref.price)} · min {usd(ref.min)} · max {usd(ref.max)} · spread across exchanges ±{Math.round(ref.bandBps)} bps ·{" "}
                <strong>reference age {ageLabel(ref.ageSec)}</strong> (median of the five). CoinGecko republishes each futures row about every 10 minutes, so the reference lags the live pool price.
                Top 5 by volume of {ref.nFresh} perpetual markets that traded in the last 15 minutes.
              </p>
            </>
          ) : (
            <p className="dim">No reference (no perpetual market traded in the last 15 minutes)</p>
          )}

          <h2>Selling into the pools (Jupiter quote → USDC)</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Size</th><th>You receive</th><th>Shares</th><th>Per share</th><th>vs reference</th></tr></thead>
              <tbody>
                <Quote label="$1,000" q={d.quotes.sell1k} note={d.quotes.notes.sell1k} ref0={ref?.price ?? null} />
                <Quote label="$10,000" q={d.quotes.sell10k} note={d.quotes.notes.sell10k} ref0={ref?.price ?? null} />
              </tbody>
            </table>
          </div>
          <p className="notes">A quote is a reference value at the moment of the request, not a guaranteed fill. Not trading advice.</p>
        </>
      )}
      <Footer />
    </main>
  );
}
