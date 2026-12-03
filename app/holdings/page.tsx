"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ConnectionProvider, WalletProvider, useWallet } from "@solana/wallet-adapter-react";
import { WalletModalProvider, WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import "@solana/wallet-adapter-react-ui/styles.css";
import { Footer, Nav } from "@/app/nav";
import { bps, usd } from "@/lib/format";
import { SAMPLE_ADDRESS } from "@/lib/sample";
import type { SellEstimate } from "@/lib/sellEstimate";
import type { HoldingsResult } from "@/lib/holdingsService";

function Sell({ s, tiny }: { s: SellEstimate | null; tiny: boolean }) {
  if (tiny) return <span className="dim">small position, not quoted</span>;
  if (!s) return <span className="dim">not quoted</span>;
  if (s.kind === "full")
    return (
      <>
        {usd(s.received)} <span className="dim">({bps(s.diffVsRefBps)} vs reference)</span>
      </>
    );
  if (s.kind === "partial")
    return (
      <span title="Jupiter returned no route for the whole position">
        Up to {usd(s.tierUsd, 0)}: {bps(s.diffVsRefBps)} vs reference. <span className="dim">The whole position cannot be sold at once (insufficient liquidity).</span>
      </span>
    );
  return <span className="dim">Quote unavailable ({s.reason})</span>;
}

function Holdings() {
  const { publicKey } = useWallet();
  const [input, setInput] = useState("");
  const [res, setRes] = useState<HoldingsResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const look = useCallback(async (address: string) => {
    setBusy(true);
    setErr(null);
    setRes(null);
    try {
      const r = await fetch(`/api/holdings?address=${encodeURIComponent(address)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) setErr(j.error === "invalid address" ? "That does not look like a Solana address" : (j.error ?? `HTTP ${r.status}`));
      else setRes(j);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  // /holdings#<address> opens with that address already checked (shareable link)
  useEffect(() => {
    const h = window.location.hash.slice(1);
    if (h) {
      setInput(h);
      look(h);
    }
  }, [look]);

  useEffect(() => {
    if (publicKey) {
      setInput(publicKey.toBase58());
      look(publicKey.toBase58());
    }
  }, [publicKey, look]);

  return (
    <>
      <p className="sub">
        Your xStocks: raw amount, multiplier, shares, corrected value, value at the futures reference, and a Jupiter sell quote. Read-only: no signing, no transactions.
      </p>
      <div className="row">
        <WalletMultiButton />
        <span className="dim">or paste an address</span>
      </div>
      <div className="row">
        <input type="text" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Solana address" spellCheck={false} />
        <button disabled={busy || !input.trim()} onClick={() => look(input.trim())}>Check</button>
        <button disabled={busy} onClick={() => { setInput(SAMPLE_ADDRESS.address); look(SAMPLE_ADDRESS.address); }}>Try the sample</button>
      </div>
      <p className="notes">Sample = {SAMPLE_ADDRESS.label}</p>
      {busy && <p className="dim">Loading… (sell quotes can take several seconds)</p>}
      {err && <p className="bad">{err}</p>}
      {res && (
        <>
          {res.holdings.length === 0 ? (
            <p className="dim">No genuine xStocks found at this address.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Ticker</th><th>Raw amount</th><th>Multiplier</th><th>Shares</th><th>Corrected value</th><th>Value at reference</th><th>Sell quote (Jupiter)</th></tr>
                </thead>
                <tbody>
                  {res.holdings.map((h) => (
                    <tr key={h.mint}>
                      <td><a href={`/token/${encodeURIComponent(h.ticker)}`}><strong>{h.ticker}</strong></a></td>
                      <td>{h.rawQty.toLocaleString("en-US", { maximumFractionDigits: 6 })}</td>
                      <td>{h.multiplier === null ? "—" : h.multiplier.toFixed(5)}</td>
                      <td>{h.shares === null ? "—" : h.shares.toLocaleString("en-US", { maximumFractionDigits: 6 })}</td>
                      <td>{usd(h.valuePool)}</td>
                      <td>{h.valueRef === null ? <span className="dim">no reference</span> : usd(h.valueRef)}</td>
                      <td className="wrap"><Sell s={h.sell} tiny={h.tiny} /></td>
                    </tr>
                  ))}
                  <tr>
                    <td><strong>Total</strong></td><td /><td /><td />
                    <td>{usd(res.totals.valuePool)}</td>
                    <td>{res.totals.valueRef === null ? "—" : usd(res.totals.valueRef)}</td>
                    <td className="wrap">{res.totals.allFull && res.totals.sellFull !== null ? usd(res.totals.sellFull) : <span className="dim">—</span>}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
          <p className="notes">
            Shares = raw amount × effective multiplier. Corrected value = shares × per-share price (pool price ÷ multiplier). Reference = futures median.
            If the whole position cannot be quoted, the largest of $100k / $10k / $1k that can be quoted is shown instead. A quote is a reference value, not a guaranteed fill. Not trading advice.
          </p>
        </>
      )}
    </>
  );
}

export default function HoldingsPage() {
  // ConnectionProvider is required by the wallet adapter, but this app never calls RPC from the browser (reads happen server-side)
  const wallets = useMemo(() => [], []);
  return (
    <main>
      <Nav />
      <h1>My holdings</h1>
      <ConnectionProvider endpoint="https://api.mainnet-beta.solana.com">
        <WalletProvider wallets={wallets} autoConnect={false}>
          <WalletModalProvider>
            <Holdings />
          </WalletModalProvider>
        </WalletProvider>
      </ConnectionProvider>
      <Footer />
    </main>
  );
}
