"use client";

import { useEffect, useState } from "react";
import { Footer, Nav } from "@/app/nav";
import { bps, usd } from "@/lib/format";
import type { Flow } from "@/lib/flow";
import example from "@/data/brkb_36h.json";

type Hour = { t: number; token: number; futures: number; diffBps: number; volumeUsd: number };
const hours = example.hours as Hour[];

/** BRK.Bx の 36 時間: 上段 = 出来高（対数軸の棒）、下段 = トークンと先物の差（bps） */
function Chart() {
  const W = 960, pad = { l: 56, r: 12, t: 12, b: 28 }, h1 = 140, h2 = 120, gap = 28;
  const H = pad.t + h1 + gap + h2 + pad.b;
  const n = hours.length;
  const r2 = (v: number) => Math.round(v * 100) / 100; // サーバーとブラウザで末尾桁がずれないよう丸める
  const bw = r2((W - pad.l - pad.r) / n);
  const x = (i: number) => r2(pad.l + i * bw);
  const lv = (v: number) => Math.log10(Math.max(v, 1));
  const vmax = Math.max(...hours.map((h) => lv(h.volumeUsd)));
  const dmax = 60;
  const yv = (v: number) => r2(pad.t + h1 - (lv(v) / vmax) * h1);
  const yd = (d: number) => r2(pad.t + h1 + gap + h2 / 2 - (d / dmax) * (h2 / 2));
  const spike = hours.findIndex((h) => h.t === 1796166000);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="BRK.Bx 36 時間の出来高とトークン・先物の差">
      {[1e2, 1e4, 1e6].map((v) => (
        <g key={v}>
          <line x1={pad.l} x2={W - pad.r} y1={yv(v)} y2={yv(v)} stroke="var(--line)" />
          <text x={pad.l - 6} y={yv(v) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">${v >= 1e6 ? `${v / 1e6}M` : `${v / 1e3}k`.replace("0.1k", "100")}</text>
        </g>
      ))}
      {hours.map((h, i) => (
        <rect key={h.t} x={r2(x(i) + 1)} y={yv(h.volumeUsd)} width={r2(bw - 2)} height={r2(pad.t + h1 - yv(h.volumeUsd))} fill="var(--warn)" opacity={i >= spike ? 0.9 : 0.5} />
      ))}
      <text x={pad.l} y={pad.t + 10} fontSize="11" fill="var(--muted)">出来高（USD、対数軸）</text>
      <line x1={pad.l} x2={W - pad.r} y1={yd(0)} y2={yd(0)} stroke="var(--line)" />
      {[-50, 50].map((d) => (
        <g key={d}>
          <line x1={pad.l} x2={W - pad.r} y1={yd(d)} y2={yd(d)} stroke="var(--line)" strokeDasharray="3 3" />
          <text x={pad.l - 6} y={yd(d) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{d > 0 ? "+" : ""}{d}</text>
        </g>
      ))}
      <text x={pad.l - 6} y={yd(0) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">0</text>
      {hours.map((h, i) => (
        <rect key={h.t} x={r2(x(i) + 1)} y={r2(Math.min(yd(0), yd(h.diffBps)))} width={r2(bw - 2)} height={r2(Math.abs(yd(h.diffBps) - yd(0)))} fill={h.diffBps >= 0 ? "var(--good)" : "var(--bad)"} />
      ))}
      <text x={pad.l} y={pad.t + h1 + gap - 6} fontSize="11" fill="var(--muted)">トークン − 先物（bps、Binance）</text>
      {hours.map((h, i) =>
        i % 6 === 0 ? (
          <text key={h.t} x={r2(x(i) + bw / 2)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--muted)">
            {new Date(h.t * 1000).toISOString().slice(5, 13).replace("T", " ")}Z
          </text>
        ) : null,
      )}
    </svg>
  );
}

const ago = (sec: number | null, now: number) => (sec === null ? "—" : `${Math.max(0, Math.round((now - sec) / 60))} 分前`);

export default function FlowPage() {
  const [f, setF] = useState<Flow | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/flow", { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json();
        if (!alive) return;
        if (!r.ok) setErr(j.error ?? `HTTP ${r.status}`);
        else setF(j);
      })
      .catch((e) => alive && setErr((e as Error).message));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <main>
      <Nav />
      <h1>資金の流れ</h1>
      <p className="sub">株トークンを建値にしているプール（ミーム／株）の集計。建値として流れた 24 時間の出来高を、その株トークン自身の対 USD プール残高で割った比を見る。</p>
      {err && <p className="bad">取得に失敗: {err}</p>}
      {!f && !err && <p className="dim">読み込み中（5 ページ取得するので数秒かかる）…</p>}
      {f && (
        <>
          <h2>株トークンごと</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>建値の株トークン</th><th>建値にしているプール数</th><th>残高の合計</th><th>24h 出来高の合計</th><th>自身の対 USD プール残高</th><th>出来高 ÷ 自身の残高</th></tr>
              </thead>
              <tbody>
                {f.stocks.map((s) => (
                  <tr key={s.mint ?? s.symbol}>
                    <td>{s.tracked ? <a href={`/token/${encodeURIComponent(s.symbol)}`}><strong>{s.symbol}</strong></a> : <span className="dim">{s.symbol}（対象外）</span>}</td>
                    <td>{s.pools}</td>
                    <td>{usd(s.reserve, 0)}</td>
                    <td>{usd(s.vol24, 0)}</td>
                    <td>{s.ownReserve === null ? "—" : usd(s.ownReserve, 0)}</td>
                    <td>{s.ratio === null ? "—" : `${s.ratio.toFixed(1)} 倍`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="notes">残高順に上位 {f.pages} ページ（最大 500 プール）を集計。対象外 = 本物の xStocks（mint が Xs で始まり台帳にある）と確認できない株トークン。{f.stale && "取得に失敗した分は古いキャッシュ。"}</p>

          <h2>直近 24 時間に作られた株建てプール（{f.recent.length} 件）</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>プール</th><th>DEX</th><th>作成</th><th>残高</th><th>24h 出来高</th></tr></thead>
              <tbody>
                {f.recent.slice(0, 40).map((p) => (
                  <tr key={p.address}>
                    <td title={p.address}>{p.name}</td><td>{p.dex ?? "—"}</td><td>{ago(p.createdAt, f.asOf)}</td><td>{usd(p.reserve, 0)}</td><td>{usd(p.vol24, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="notes">残高上位 {f.pages} ページに入ったものだけ。作成から 24 時間以内。</p>
        </>
      )}

      <h2>実例: BRK.Bx の 36 時間（2026-12-01 11:00Z〜12-02 22:00Z）</h2>
      <Chart />
      <p>
        出来高は、12/1 23:00Z より前は 1 時間 $18〜$2,580 で、23:00Z の 1 時間に $11.0M になった。同じ 1 時間に先物（Binance）も $576.74 から $565.91 へ -1.9% 動いた。
        トークン（本物のプールの中央値）と先物の差は、36 時間を通して -41〜+50bps だった。
      </p>
      <p className="notes">
        出どころ: トークン側 = CoinGecko のオンチェーン API（本物の BRK.Bx の 8 プール、1 時間足の終値の中央値、2026-12-02 22:25 UTC 取得）。先物 = Binance の公開 API（BRKBUSDT 無期限、1 時間足の終値）。出来高 = 同じ 8 プールの合計。事例 1 件で、売買の示唆ではない。
      </p>
      <Footer />
    </main>
  );
}
