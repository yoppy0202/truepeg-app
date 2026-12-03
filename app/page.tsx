"use client";

import { useEffect, useState } from "react";
import { Nav } from "@/app/nav";
import type { Board, BoardRow } from "@/lib/types";

const STATE_LABEL = { regular: "取引時間", extended: "時間外", closed: "休場" } as const;

const usd = (x: number | null, d = 2) =>
  x === null ? "—" : x.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: d, maximumFractionDigits: d });
const bps = (x: number | null) => (x === null ? "—" : `${x >= 0 ? "+" : ""}${Math.round(x).toLocaleString("en-US")} bps`);

function remaining(sec: number): string {
  if (sec <= 0) return "まもなく";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h >= 24 ? `${Math.floor(h / 24)}日${h % 24}時間` : h > 0 ? `${h}時間${m}分` : `${m}分`;
}

function Deviation({ r }: { r: BoardRow }) {
  if (!r.reference) return <span className="dim">参照なし</span>;
  if (r.deviationBps === null) return <span className="dim">—</span>;
  if (r.thin || r.old) return <span className="dim" title="印の付いた銘柄は強調しない">{bps(r.deviationBps)}</span>;
  if (r.withinBand) return <span className="dim" title={`誤差幅 ±${Math.round(r.reference.bandBps)} bps の内側`}>判定不能（誤差の範囲） {bps(r.deviationBps)}</span>;
  return <span className={r.deviationBps > 0 ? "warn" : "bad"}>{bps(r.deviationBps)}</span>;
}

function Row({ r }: { r: BoardRow }) {
  const m = r.multiplier;
  return (
    <tr>
      <td title={r.mint}>
        <a href={`/token/${encodeURIComponent(r.ticker)}`}><strong>{r.ticker}</strong></a>
        {r.thin && <span className="badge" title="採用プールの残高が $50k 未満（最後の約定の値）"> 薄い</span>}
        {r.old && <span className="badge" title="直近 1 時間の約定が 0 件（古い値）"> 古い</span>}
      </td>
      <td>{r.thinPool ? <span className="dim">残高不足</span> : usd(r.perShare)}</td>
      <td>
        {r.reference ? (
          <>
            {usd(r.reference.price)} <span className="dim">± {Math.round(r.reference.bandBps)} bps</span>
          </>
        ) : (
          <span className="dim">参照なし</span>
        )}
      </td>
      <td><Deviation r={r} /></td>
      <td className="dim" title="倍率を掛けていない生のプール価格との乖離">{r.reference ? bps(r.rawDeviationBps) : "—"}</td>
      <td>{m ? m.effective.toFixed(5) : <span className="dim">—</span>}</td>
      <td>
        {m?.pending && m.next ? (
          <span className="warn">{m.next.toFixed(5)}（{remaining(r.secondsToChange ?? 0)}後）</span>
        ) : (
          <span className="dim">なし</span>
        )}
      </td>
      <td>{r.reserveUsd === null ? "—" : usd(r.reserveUsd, 0)}</td>
    </tr>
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
      <h1>一覧</h1>
      <p className="sub">Solana のトークン化株を、チェーン上の倍率で 1 株あたりに直し、24 時間動く先物と誤差幅つきで比べる。</p>
      {err && <p className="bad">取得に失敗: {err}</p>}
      {!board && !err && <p className="dim">読み込み中（初回は銘柄の発見に数十秒かかる）…</p>}
      {board && (
        <>
          <div className="meta">
            <span>米国市場: <span className="badge">{STATE_LABEL[board.marketState]}</span></span>
            <span>価格と先物の取得時刻: {new Date(board.asOf * 1000).toISOString().slice(11, 16)} UTC（同時刻の組）</span>
            {board.stale && <span className="warn">更新に失敗したため、{new Date(board.asOf * 1000).toISOString().slice(11, 16)} UTC 時点の組を表示中</span>}
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>銘柄</th>
                  <th>1 株あたり（補正後）</th>
                  <th>参照（先物の中央値）± 誤差幅</th>
                  <th>乖離</th>
                  <th>補正前の乖離</th>
                  <th>倍率</th>
                  <th>予定されている倍率の変更</th>
                  <th>最大プールの残高</th>
                </tr>
              </thead>
              <tbody>{board.rows.map((r) => <Row key={r.mint} r={r} />)}</tbody>
            </table>
          </div>
          {board.warnings.length > 0 && (
            <p className="notes">注記: {board.warnings.join(" / ")}</p>
          )}
          <p className="notes">
            参照 = 直近 15 分に約定のある無期限先物の出来高上位 5 市場の中央値。誤差幅 = その 5 市場の最小〜最大（下限 ±10 bps）。参照が取れない銘柄は値を作らない。売買の合図ではない。
          </p>
        </>
      )}
      <footer>
        Data by <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko API</a>
      </footer>
    </main>
  );
}
