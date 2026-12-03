"use client";

import { use, useEffect, useState } from "react";
import { Footer, Nav } from "@/app/nav";
import { bps, hhmm, usd } from "@/lib/format";
import type { SellQuote } from "@/lib/jupiter";
import type { TokenDetail } from "@/lib/detail";

function Quote({ label, q, note, ref0 }: { label: string; q: SellQuote | null; note: string | null; ref0: number | null }) {
  return (
    <tr>
      <td>{label}</td>
      {q ? (
        <>
          <td>{usd(q.received)}</td>
          <td>{q.shares.toFixed(4)} 株</td>
          <td>{usd(q.receivedPerShare)}</td>
          <td className={q.diffVsRefBps !== null && q.diffVsRefBps < 0 ? "bad" : ""}>{ref0 ? bps(q.diffVsRefBps) : "—"}</td>
        </>
      ) : (
        <td colSpan={4} className="dim">見積もり不可{note ? `（${note}）` : ""}</td>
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
      {err && <p className="bad">取得に失敗: {err}</p>}
      {!d && !err && <p className="dim">読み込み中（売り見積もりに数秒かかる）…</p>}
      {d && (
        <>
          <p className="sub" title={d.mint}>mint: {d.mint.slice(0, 8)}…{d.mint.slice(-6)} ／ 価格と先物の取得時刻 {hhmm(d.asOf)} UTC{d.stale && "（更新に失敗、この時点の組）"}</p>

          <h2>倍率</h2>
          <p>
            現在の倍率 <strong>{m ? m.effective.toFixed(5) : "—"}</strong>
            {m?.pending && m.next && (
              <span className="warn"> ／ 次の値 {m.next.toFixed(5)}、有効時刻 {new Date(m.effectiveAt * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC</span>
            )}
            {m && !m.pending && <span className="dim"> ／ 予定されている変更なし</span>}
          </p>

          <h2>プール</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>プール</th><th>DEX</th><th>価格（生のトークン）</th><th>1 株あたり</th><th>残高</th><th>24h 出来高</th><th>直近 1 時間の約定</th></tr></thead>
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
              ? `プール間の価格差（残高 $10k 以上の ${d.poolSpread.n} 件、1 株あたり）: 最大 − 最小 = ${usd(d.poolSpread.usd)}（${bps(d.poolSpread.bps)}）`
              : "プール間の価格差: 残高 $10k 以上のプールが 2 件未満のため出さない"}
            。薄い灰色は残高 $10k 未満で、価格差に含めない。
          </p>

          <h2>参照に使った先物</h2>
          {ref ? (
            <>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>市場</th><th>価格</th><th>24h 出来高</th><th>最終約定から</th></tr></thead>
                  <tbody>
                    {ref.components.map((c) => (
                      <tr key={c.market}><td>{c.market}</td><td>{usd(c.price)}</td><td>{usd(c.volume24h, 0)}</td><td>{c.ageSec} 秒</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="notes">中央値 {usd(ref.price)} ／ 最小 {usd(ref.min)} ／ 最大 {usd(ref.max)} ／ 誤差幅 ±{Math.round(ref.bandBps)} bps（直近 15 分に約定のある無期限 {ref.nFresh} 市場のうち出来高上位 5）</p>
            </>
          ) : (
            <p className="dim">参照なし（直近 15 分に約定のある無期限先物が無い）</p>
          )}

          <h2>売った場合の受取額（Jupiter の見積もり → USDC）</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>金額</th><th>受取額</th><th>株数</th><th>1 株あたり</th><th>参照との差</th></tr></thead>
              <tbody>
                <Quote label="$1,000" q={d.quotes.sell1k} note={d.quotes.notes.sell1k} ref0={ref?.price ?? null} />
                <Quote label="$10,000" q={d.quotes.sell10k} note={d.quotes.notes.sell10k} ref0={ref?.price ?? null} />
              </tbody>
            </table>
          </div>
          <p className="notes">見積もりは取得した瞬間の値で、約定を保証しない。売買の合図ではない。</p>
        </>
      )}
      <Footer />
    </main>
  );
}
