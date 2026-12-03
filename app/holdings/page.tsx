"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ConnectionProvider, WalletProvider, useWallet } from "@solana/wallet-adapter-react";
import { WalletModalProvider, WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import "@solana/wallet-adapter-react-ui/styles.css";
import { Footer, Nav } from "@/app/nav";
import { usd } from "@/lib/format";
import { SAMPLE_ADDRESS } from "@/lib/sample";
import type { HoldingsResult } from "@/lib/holdingsService";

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
      if (!r.ok) setErr(j.error === "invalid address" ? "アドレスの形が正しくない" : (j.error ?? `HTTP ${r.status}`));
      else setRes(j);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  // /holdings#<アドレス> で開くと、そのアドレスを確認する（リンクの共有用）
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
        保有する xStocks の、生の数量・倍率・株数・補正後の評価額・参照価格での評価額・全量を売った場合の見積もり。読み取りだけで、署名や送金は求めない。
      </p>
      <div className="row">
        <WalletMultiButton />
        <span className="dim">またはアドレスを貼る</span>
      </div>
      <div className="row">
        <input type="text" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Solana のアドレス" spellCheck={false} />
        <button disabled={busy || !input.trim()} onClick={() => look(input.trim())}>確認する</button>
        <button disabled={busy} onClick={() => { setInput(SAMPLE_ADDRESS.address); look(SAMPLE_ADDRESS.address); }}>サンプルで試す</button>
      </div>
      <p className="notes">サンプル = {SAMPLE_ADDRESS.label}</p>
      {busy && <p className="dim">読み込み中（売り見積もりに数秒〜十数秒かかる）…</p>}
      {err && <p className="bad">{err}</p>}
      {res && (
        <>
          {res.holdings.length === 0 ? (
            <p className="dim">対象の xStocks（本物の mint）の保有は見つからなかった。</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>銘柄</th><th>生の数量</th><th>倍率</th><th>株数</th><th>補正後の評価額</th><th>参照価格での評価額</th><th>全量を売った場合（Jupiter）</th></tr>
                </thead>
                <tbody>
                  {res.holdings.map((h) => (
                    <tr key={h.mint}>
                      <td><a href={`/token/${encodeURIComponent(h.ticker)}`}><strong>{h.ticker}</strong></a></td>
                      <td>{h.rawQty.toLocaleString("en-US", { maximumFractionDigits: 6 })}</td>
                      <td>{h.multiplier === null ? "—" : h.multiplier.toFixed(5)}</td>
                      <td>{h.shares === null ? "—" : h.shares.toLocaleString("en-US", { maximumFractionDigits: 6 })}</td>
                      <td>{usd(h.valuePool)}</td>
                      <td>{h.valueRef === null ? <span className="dim">参照なし</span> : usd(h.valueRef)}</td>
                      <td>{h.tiny ? <span className="dim">少額のため取らない</span> : h.sellQuote === null ? <span className="dim">見積もり不可{h.sellNote ? `（${h.sellNote}）` : ""}</span> : usd(h.sellQuote)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td><strong>合計</strong></td><td /><td /><td />
                    <td>{usd(res.totals.valuePool)}</td>
                    <td>{res.totals.valueRef === null ? "—" : usd(res.totals.valueRef)}</td>
                    <td>{res.totals.sellQuote === null ? "—" : usd(res.totals.sellQuote)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
          <p className="notes">
            株数 = 生の数量 × 有効な倍率。補正後の評価額 = 株数 × 1 株あたりの価格（プール価格 ÷ 倍率）。参照価格 = 先物の中央値。見積もりは取得した瞬間の値で、約定を保証しない。
          </p>
        </>
      )}
    </>
  );
}

export default function HoldingsPage() {
  // ConnectionProvider は必須の部品だが、このアプリはブラウザから RPC を呼ばない（読み取りはサーバー側）
  const wallets = useMemo(() => [], []);
  return (
    <main>
      <Nav />
      <h1>保有の確認</h1>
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
