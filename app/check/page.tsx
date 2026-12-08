"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { LevelChip, VerdictChip } from "@/app/chip";
import { useT } from "@/app/i18n";
import { SustainBadge, WatchNote } from "@/app/sustain";
import { Term } from "@/app/tip";
import { THRESHOLDS, ladderSizes, largestWithin, type LadderRow } from "@/lib/checks";
import { pct, pctAbs, pctRange, usd } from "@/lib/format";
import { limitNotice } from "@/lib/limitNotice";
import { isSidesNote } from "@/lib/poolQuoteVerdict";
import { rowFromResponse, rowText } from "@/lib/quoteRow";
import { viaText } from "@/lib/quoteSource";
import { SAMPLE_ADDRESS } from "@/lib/sample";
import type { CheckBase } from "@/lib/check";
import type { SizeQuote } from "@/lib/jupiter";
import type { HoldingsResult } from "@/lib/holdingsService";
import type { Board } from "@/lib/types";

type Side = "sell" | "buy";
type Row = { usd: number; label: string; state: "loading" | "ok" | "none" | "error"; quote?: SizeQuote };

const usdSigned = (x: number | null | undefined) => (x == null ? "—" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${usd(Math.abs(x))}`);

export default function CheckPage() {
  const { t, d: tr } = useT();
  const [tickers, setTickers] = useState<string[]>([]);
  const [token, setToken] = useState("STRCx");
  const [side, setSide] = useState<Side>("sell");
  const [amount, setAmount] = useState("1000");
  const [base, setBase] = useState<CheckBase | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [holdNotice, setHoldNotice] = useState<string | null>(null);
  const last = useRef<{ base: CheckBase; rows: Row[]; done: boolean; ran: { side: Side; usd: number } } | null>(null);
  const [addr, setAddr] = useState("");
  const [hold, setHold] = useState<HoldingsResult | null>(null);
  const [holdErr, setHoldErr] = useState<string | null>(null);
  const runId = useRef(0);
  const ran = useRef<{ side: Side; usd: number } | null>(null);
  const ranToken = useRef("");

  const run = useCallback(async (t: string, s: Side, amountUsd: number) => {
    const id = ++runId.current;
    setBusy(true);
    setErr(null);
    setNotice(null);
    setBase(null);
    setDone(false);
    const sizes = ladderSizes(amountUsd);
    setRows(sizes.map((z) => ({ ...z, state: "loading" })));
    ran.current = { side: s, usd: amountUsd };
    ranToken.current = t;
    // 制限（429・503）に当たったとき、この実行で何も取れていなければ直前の結果に戻す。取れた分があればそれを残す
    let got = 0;
    const onLimit = (message: string) => {
      setNotice(message);
      const prev = last.current;
      if (got === 0 && prev) {
        ran.current = prev.ran;
        setBase(prev.base);
        setRows(prev.rows);
        setDone(prev.done);
      } else if (got === 0) setRows([]);
      else setRows((r) => r.map((p) => (p.state === "loading" ? { ...p, state: "error" } : p)));
    };
    try {
      const r = await fetch(`/api/check?token=${encodeURIComponent(t)}`, { cache: "no-store" });
      const j = await r.json();
      if (id !== runId.current) return;
      const n = limitNotice(r.status, j, r.headers.get("retry-after"));
      if (n) return onLimit(n);
      if (!r.ok) {
        setErr(j.error ?? `HTTP ${r.status}`);
        setRows([]);
        return;
      }
      setBase(j);
      // 入力額を先に、残りは小さい順に。取れた分から表示する
      const order = [...sizes].sort((a, b) => (a.usd === amountUsd ? -1 : b.usd === amountUsd ? 1 : a.usd - b.usd));
      const results = new Map<number, Row>();
      for (const z of order) {
        const q = await fetch(`/api/quote?token=${encodeURIComponent(t)}&side=${s}&amount=${z.usd}`, { cache: "no-store" });
        const qj = await q.json();
        if (id !== runId.current) return;
        const rr = rowFromResponse(q.status, qj, q.headers.get("retry-after"));
        if (rr.limit) return onLimit(rr.limit);
        const next: Row = { ...z, state: rr.state, quote: rr.quote };
        got++;
        results.set(z.usd, next);
        setRows((prev) => prev.map((p) => (p.usd === z.usd ? next : p)));
      }
      if (id === runId.current) {
        setDone(true);
        last.current = { base: j, rows: sizes.map((z) => results.get(z.usd) ?? { ...z, state: "error" as const }), done: true, ran: { side: s, usd: amountUsd } };
      }
    } catch (e) {
      if (id === runId.current) setErr((e as Error).message);
    } finally {
      if (id === runId.current) setBusy(false);
    }
  }, []);

  // 取れなかった行（Quote unavailable）だけを取り直す。成功した行はそのまま残す。上限（429・503）に当たったら注意を出して、行は取り直せる状態に戻す
  const retryRow = useCallback(async (rowUsd: number) => {
    const t = ranToken.current;
    const s = ran.current?.side;
    if (!t || !s) return;
    const id = runId.current;
    const setState = (f: (p: Row) => Row) =>
      setRows((prev) => {
        const next = prev.map((p) => (p.usd === rowUsd ? f(p) : p));
        if (last.current) last.current = { ...last.current, rows: next };
        return next;
      });
    setNotice(null);
    setState((p) => ({ ...p, state: "loading", quote: undefined }));
    try {
      const q = await fetch(`/api/quote?token=${encodeURIComponent(t)}&side=${s}&amount=${rowUsd}`, { cache: "no-store" });
      const qj = await q.json().catch(() => null);
      if (id !== runId.current) return;
      const rr = rowFromResponse(q.status, qj, q.headers.get("retry-after"));
      if (rr.limit) setNotice(rr.limit);
      setState((p) => ({ ...p, state: rr.state, quote: rr.quote }));
    } catch {
      if (id === runId.current) setState((p) => ({ ...p, state: "error", quote: undefined }));
    }
  }, []);

  const lookWallet = useCallback(async (a: string) => {
    setHoldErr(null);
    setHoldNotice(null);
    try {
      // アドレスは URL に入れず POST の本文で送る（アクセスログに残さない）。サーバーは保存しない
      const r = await fetch("/api/holdings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: a, quotes: false }), cache: "no-store" });
      const j = await r.json();
      const n = limitNotice(r.status, j, r.headers.get("retry-after"));
      if (n) return setHoldNotice(n); // 直前の保有の一覧はそのまま残す
      if (!r.ok) {
        setHold(null);
        setHoldErr(tr(j.error ?? `HTTP ${r.status}`));
      } else setHold(j);
    } catch (e) {
      setHoldErr((e as Error).message);
    }
  }, [tr]);

  useEffect(() => {
    fetch("/api/board", { cache: "no-store" })
      .then((r) => r.json())
      .then((b: Board) => setTickers((b.rows ?? []).filter((r) => r.poolPrice !== null).map((r) => r.ticker)))
      .catch(() => undefined);
    // /check?token=STRCx&side=sell&amount=10000 で、その内容をすぐ確認する。/check#<address> で、そのアドレスの保有を並べる
    const q = new URLSearchParams(window.location.search);
    const t = q.get("token");
    const s = q.get("side") === "buy" ? "buy" : "sell";
    const a = Number(q.get("amount"));
    if (t) {
      setToken(t);
      setSide(s);
      if (Number.isFinite(a) && a >= 1) {
        setAmount(String(a));
        run(t, s, a);
      }
    }
    const h = window.location.hash.slice(1);
    if (h) {
      setAddr(h);
      lookWallet(h);
    }
  }, [run, lookWallet]);

  const amountUsd = Number(amount);
  const valid = Number.isFinite(amountUsd) && amountUsd >= 1 && amountUsd <= 1_000_000;
  const complete = rows.length > 0 && rows.every((r) => r.state !== "loading");
  const mine = rows.find((r) => ran.current && r.usd === ran.current.usd);
  const ladder: LadderRow[] = rows.map((r) => ({ usd: r.usd, label: r.label, impactBps: r.quote?.impactBps ?? null }));
  const best = largestWithin(ladder, ran.current?.side ?? side);

  return (
    <main>
      <h1>{t("chk.title")}</h1>
      <p className="lead">{t("chk.sub")}</p>

      <div className="panel">
      <div className="form">
        <label>
          {t("chk.token")}
          <select value={token} onChange={(e) => setToken(e.target.value)}>
            {(tickers.length ? tickers : [token]).map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>
        <label>
          {t("chk.side")}
          <select value={side} onChange={(e) => setSide(e.target.value as Side)}>
            <option value="sell">{t("chk.sell")}</option>
            <option value="buy">{t("chk.buy")}</option>
          </select>
        </label>
        <label>
          {t("chk.amount")}
          <input type="number" min={1} max={10000000} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <button className="primary" disabled={busy || !valid} onClick={() => run(token, side, amountUsd)}>{t("chk.go")}</button>
      </div>

      <details className="not-listed" open={!!hold || !!addr}>
        <summary>{t("chk.paste")}</summary>
        <div className="row">
          <input type="text" value={addr} onChange={(e) => setAddr(e.target.value)} placeholder={t("chk.addr.ph")} spellCheck={false} />
          <button disabled={!addr.trim()} onClick={() => lookWallet(addr.trim())}>{t("chk.holdings")}</button>
          <button onClick={() => { setAddr(SAMPLE_ADDRESS.address); lookWallet(SAMPLE_ADDRESS.address); }}>{t("chk.sample")}</button>
        </div>
        <p className="notes">{t("chk.notStored")}</p>
        <p className="notes">{t("chk.sampleIs", { label: SAMPLE_ADDRESS.label })}</p>
        {holdNotice && <p className="warn">{tr(holdNotice)}</p>}
        {holdErr && <p className="bad">{holdErr}</p>}
        {hold && (hold.holdings.length === 0 ? (
          <p className="dim">{t("chk.noHold")}</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t("chk.token")}</th>
                  <th><Term t="Onchain balance" /></th>
                  <th><Term t="Multiplier" /></th>
                  <th><Term t="Displayed balance (shares)" /></th>
                  <th>{t("chk.col.vpool")}</th>
                  <th>{t("chk.col.vref")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {hold.holdings.map((h) => (
                  <tr key={h.mint}>
                    <td><strong>{h.ticker}</strong></td>
                    <td>{h.rawQty.toLocaleString("en-US", { maximumFractionDigits: 6 })}</td>
                    <td>{h.multiplier === null ? "—" : h.multiplier.toFixed(5)}</td>
                    <td>{h.shares === null ? "—" : h.shares.toLocaleString("en-US", { maximumFractionDigits: 6 })}</td>
                    <td>{usd(h.valuePool)}</td>
                    <td>{h.valueRef === null ? <span className="dim">{t("chk.noRef")}</span> : usd(h.valueRef)}</td>
                    <td>
                      <button
                        disabled={busy || h.valuePool === null || h.valuePool < 1}
                        onClick={() => {
                          const v = Math.max(1, Math.round(h.valuePool ?? 0));
                          setToken(h.ticker);
                          setSide("sell");
                          setAmount(String(v));
                          run(h.ticker, "sell", v);
                        }}
                      >
                        {t("chk.go")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </details>
      </div>

      {notice && <p className="warn">{tr(notice)}</p>}
      {err && <p className="bad">{tr(err)}</p>}
      {busy && !base && !err && <p className="dim">{t("common.loading")}</p>}

      {base && (
        <>
          <div className="head-row" style={{ marginTop: "var(--s6)" }}>
            <h2 style={{ margin: 0 }}>{t("chk.head", { side: ran.current?.side === "buy" ? t("chk.buy") : t("chk.sell"), t: base.ticker, amt: usd(ran.current?.usd ?? 0, 0) })}</h2>
            <span className="dim">{t("chk.attention", { n: base.attention, m: base.checks.length, t: new Date(base.asOf * 1000).toISOString().slice(11, 16) })}</span>
          </div>
          {base.refUnavailable && <p className="warn">{t("tok.noVerdict")}</p>}
          <ul className="checks">
            {base.checks.map((c) => (
              <li key={c.key}>
                <span><LevelChip level={c.level} /></span>
                <span className="name">{tr(c.name)}</span>
                <span className="dim">{tr(c.reason)}</span>
              </li>
            ))}
          </ul>
          <p className="more">{t("chk.thresholds")} <Link href="/method">{t("nav.method")}</Link>.</p>

          <h2>{t("chk.cost")}</h2>
          {mine?.state === "ok" && mine.quote ? (
            <div className="cards-row" style={{ marginTop: "var(--s3)" }}>
              <div className="stat compact">
                <div className="k">{mine.quote.side === "sell" ? t("chk.receive") : t("chk.pay")}</div>
                <div className="v">{usd(mine.quote.usdc)}</div>
                <div className="n">{t("chk.card.perShare", { p: usd(mine.quote.pricePerShare) })}{mine.quote.side === "buy" && ` · ${t("chk.receive")} ${mine.quote.shares.toFixed(4)}`}</div>
                {viaText(mine.quote.source) && <div className="n" translate="no">{t("tok.via", { v: viaText(mine.quote.source) as string })}</div>}
              </div>
              <div className="stat compact">
                <div className="k"><Term t="Price impact" /></div>
                <div className="v">{pct(mine.quote.impactBps)}</div>
                <div className="n">{t("chk.card.impact.n")}</div>
              </div>
              <div className="stat compact">
                <div className="k"><Term t="vs reference price" /></div>
                <div className="v">{pct(mine.quote.costBps)}</div>
                <div className="n">
                  {usdSigned(mine.quote.costUsd)} · {t("chk.col.ref")} {usd(base.referencePrice)}{" "}
                  <span className="verdict">
                    <VerdictChip label={base.verdict} checked={base.onchain} />
                    <SustainBadge s={base.sustain} />
                    <WatchNote s={base.sustain} />
                    {base.onchain && <span className="badge onchain" title={t("pq.chip.tip")}>{t("pq.chip")}</span>}
                    {base.verdict === "Differ" ? (
                      <span>{t("board.differ.pool", { p: pct(base.deviationBps) })} · {t("board.differ.quote", { q: pct(base.quoteDeviationBps) })} ({pctRange(base.bandBps)})</span>
                    ) : isSidesNote(base.onchainNote) && base.poolSides ? (
                      <span>{t("board.vs.sell", { p: pct(base.poolSides.sellBps) })} · {t("board.vs.buy", { p: pct(base.poolSides.buyBps) })}</span>
                    ) : (
                      base.verdict !== "Not comparable" && (
                        <span>
                          {base.onchain ? t(base.verdict === "Discount" || (base.verdict === "Watching" && (base.deviationBps ?? 0) < 0) ? "board.vs.buy" : "board.vs.sell", { p: pct(base.deviationBps) }) : pct(base.deviationBps)} ({pctRange(base.bandBps)})
                        </span>
                      )
                    )}
                    {base.onchainNote === "routed-closer" && <span className="dim"> {t("pq.note.routedCloser")}</span>}
                    {base.onchainNote === "between" && <span className="dim"> {t("pq.note.between", { fee: base.poolSides?.feeRate != null ? pctAbs(base.poolSides.feeRate * 1e4) : "—" })}</span>}
                    {base.onchainNote === "within" && <span className="dim"> {t("pq.note.within")}</span>}
                  </span>
                </div>
              </div>
            </div>
          ) : mine?.state === "loading" ? (
            <p className="dim">{t("chk.getting")}</p>
          ) : (
            <p className="dim">
              {tr(rowText(mine?.state ?? "error"))}
              {mine?.state === "error" && <> <button onClick={() => retryRow(mine.usd)}>{t("common.tryAgain")}</button></>}
            </p>
          )}

          <h2>{t("chk.ladder")}</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">{t("chk.col.size")}</th>
                  <th scope="col">{ran.current?.side === "buy" ? t("chk.pay") : t("chk.receive")}</th>
                  <th scope="col"><Term t="Price per share" /></th>
                  <th scope="col"><Term t="Price impact" /></th>
                  <th scope="col"><Term t="vs reference price" /></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.usd}>
                    <td>{usd(r.usd, 0)} {r.label && <span className="dim">· {r.label}</span>}</td>
                    {r.state === "ok" && r.quote ? (
                      <>
                        <td>{usd(r.quote.usdc)}</td>
                        <td>{usd(r.quote.pricePerShare)}</td>
                        <td>{pct(r.quote.impactBps)}</td>
                        <td>{pct(r.quote.costBps)} ({usdSigned(r.quote.costUsd)})</td>
                      </>
                    ) : (
                      <td colSpan={4} className="dim">
                        {tr(rowText(r.state))}
                        {r.state === "error" && <> <button onClick={() => retryRow(r.usd)}>{t("common.tryAgain")}</button></>}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {complete && (
            <p>
              {t("chk.largest", { x: `${THRESHOLDS.ladderPct.toFixed(2)}%` })} <strong>{best === null ? t("chk.largest.none") : usd(best, 0)}</strong>
              {rows.some((r) => r.state === "error") && <span className="dim"> {t("chk.largest.some")}</span>}
            </p>
          )}
          <p className="notes">{t("chk.note1")}</p>
          <p className="notes">{t("chk.note2")}</p>
        </>
      )}
    </main>
  );
}
