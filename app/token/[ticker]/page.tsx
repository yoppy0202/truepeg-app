"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { VerdictChip } from "@/app/chip";
import { SustainBadge, WatchNote } from "@/app/sustain";
import { DevChart } from "@/app/devChart";
import { TokenEpisodes } from "@/app/episodeBand";
import { useT } from "@/app/i18n";
import { Liq } from "@/app/liq";
import { CopyAddress, PoolLink } from "@/app/poolLink";
import { Term } from "@/app/tip";
import { verdictLabel } from "@/lib/band";
import { ageLabel, hhmm, lastTradeLabel, pct, pctAbs, pctRange, usd } from "@/lib/format";
import { limitNotice } from "@/lib/limitNotice";
import { MIN_BAND_BPS } from "@/lib/params";
import { dexName, displayPoolName } from "@/lib/poolLinks";
import { NO_ROUTE_TEXT } from "@/lib/quoteRow";
import { viaText } from "@/lib/quoteSource";
import { bandPosition } from "@/lib/withinBand";
import type { SellQuote } from "@/lib/jupiter";
import type { TokenDetail } from "@/lib/detail";

type TT = ReturnType<typeof useT>;

function Quote({ label, q, note, ref0, tt }: { label: string; q: SellQuote | null; note: string | null; ref0: number | null; tt: TT }) {
  return (
    <tr>
      <td>{label}</td>
      {q ? (
        <>
          <td>{usd(q.received)}</td>
          <td>{q.shares.toFixed(4)}</td>
          <td>{usd(q.receivedPerShare)}</td>
          <td className={q.diffVsRefBps !== null && q.diffVsRefBps < 0 ? "bad" : ""}>{ref0 ? pct(q.diffVsRefBps) : "—"}</td>
        </>
      ) : (
        <td colSpan={4} className="dim">{tt.d(note === "insufficient liquidity" ? NO_ROUTE_TEXT : "Quote unavailable — try again")}</td>
      )}
    </tr>
  );
}

function Stat({ k, v, n, title, via }: { k: string; v: string; n: string; title?: string; via?: string }) {
  return (
    <div className="stat compact" title={title}>
      <div className="k">{k}</div>
      <div className="v">{v}</div>
      <div className="n">{n}</div>
      {via && <div className="n" translate="no">{via}</div>}
    </div>
  );
}

/** 2 枚目の証拠: Pool quote（プールの状態から計算）。未対応の DEX・計算できないときは、その理由を出す（値を作らない） */
function PoolQuoteCard({ d, tt }: { d: TokenDetail; tt: TT }) {
  const { t } = tt;
  const pq = d.poolQuote;
  const k = t("tok.card.pq");
  if (!pq || pq.state === "pending") return <Stat k={k} v="—" n={t("tok.card.pq.pending")} />;
  if (pq.state === "unavailable") {
    // 計算できない理由（応答のまま）を出す: 「Pool quote unavailable: …」。DEX・トークンの種類で決まる理由は専用の文
    const dex = pq.kind === "unsupported-dex" ? /\(([^)]+)\)$/.exec(pq.why ?? "")?.[1] : undefined;
    const n = pq.kind === "unsupported-dex" ? `${t("tok.card.pq.unsupported")}${dex ? ` (${dex})` : ""}` : pq.kind === "unsupported-token" ? t("tok.card.pq.token") : pq.why ? t("tok.card.pq.why", { why: tt.d(pq.why) }) : t("tok.card.pq.failed");
    return <Stat k={k} v="—" n={n} />;
  }
  // 引き戻す前の値（そのとき実際に売れた・買えた値段）をドルで出す。% の判定は参照の時刻に引き戻した値
  const sell = pq.raw?.sellPerShare ?? pq.sellPerShare;
  const buy = pq.raw?.buyPerShare ?? pq.buyPerShare;
  return (
    <Stat
      k={k}
      v={`${usd(sell)}–${usd(buy)}`}
      n={t("tok.card.pq.n", { sell: usd(sell), buy: usd(buy), fee: pctAbs((pq.feeRate ?? 0) * 1e4) })}
      title={pq.midDeviationBps != null ? pct(pq.midDeviationBps) : undefined}
    />
  );
}

/** 「価格の近くの深さ」: いまの価格から ±1%・±5%・±10% 動かすのに要る額。ビットマップで確かめた範囲だけ（届かなければ more than） */
function Depth({ d, tt }: { d: TokenDetail; tt: TT }) {
  const { t } = tt;
  const pq = d.poolQuote;
  if (pq?.state !== "ok" || !pq.depth) return null;
  const cell = (s: { usd: number; atLeast: boolean; ends: boolean }) => {
    const v = usd(s.usd, 0);
    return s.atLeast ? t("tok.depth.more", { v }) : s.ends ? t("tok.depth.ends", { v }) : v;
  };
  const w = pq.within1pct;
  return (
    <>
      <h2>{t("tok.depth.title")}</h2>
      {w && <p className="notes">{t(w.atLeast ? "tok.depth.lineMore" : "tok.depth.line", { x: d.mainReserve !== null ? usd(d.mainReserve, 0) : "—", y: usd(w.usd, 0) })}</p>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">{t("tok.depth.col.move")}</th>
              <th scope="col">{t("tok.depth.col.sell")}</th>
              <th scope="col">{t("tok.depth.col.buy")}</th>
            </tr>
          </thead>
          <tbody>
            {pq.depth.map((r) => (
              <tr key={r.pct}>
                <td>±{r.pct}%</td>
                <td>{cell(r.sell)}</td>
                <td>{cell(r.buy)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="notes">{t("tok.depth.note")}</p>
    </>
  );
}

/** 大きな帯: 参照価格を中央、信頼幅を帯にして、見積もりの中央（塗りの点）とプール価格（破線の点）を置く */
function BigBand({ d, tt }: { d: TokenDetail; tt: TT }) {
  const { t } = tt;
  const band = d.judgement?.bandBps ?? null;
  const poolDev = d.poolDeviationBps ?? d.deviationBps;
  const quoteDev = d.executable?.midDeviationBps ?? null;
  const pp = bandPosition(poolDev, band);
  // Pool quote・経路の見積もりは、点ではなく Sell から Buy までの線分（売値〜買値の幅。参照の線がその中にあれば、取引できる値段の間に参照がある）
  const refPrice = d.reference?.price ?? null;
  const devOf = (v: number | null | undefined) => (v && refPrice ? (v / refPrice - 1) * 1e4 : null);
  const segOf = (sell: number | null | undefined, buy: number | null | undefined) => {
    const a = bandPosition(devOf(sell), band);
    const b = bandPosition(devOf(buy), band);
    return a === null || b === null ? null : { left: Math.min(a, b), width: Math.max(Math.abs(a - b), 1) };
  };
  const pqSeg = d.poolQuote?.state === "ok" ? segOf(d.poolQuote.sellPerShare, d.poolQuote.buyPerShare) : null;
  const rtSeg = segOf(d.executable?.sell, d.executable?.buy);
  if (band === null || (pp === null && pqSeg === null && rtSeg === null)) return null;
  const fee = d.poolQuote?.state === "ok" && d.poolQuote.feeRate != null ? pctAbs(d.poolQuote.feeRate * 1e4) : "—";
  const onchainLine = d.onchain
    ? [
        d.judgement?.verdict === "in band" ? t("tok.band.onchainInline") : (d.deviationBps ?? 0) > 0 ? t("tok.band.onchainPremium") : t("tok.band.onchainDiscount"),
        d.onchainNote === "between" ? t("pq.note.between", { fee }) : null,
        d.onchainNote === "within" ? t("pq.note.within") : null,
        d.onchainNote === "routed-closer" ? t("pq.note.routedCloser") : null,
      ].filter(Boolean).join(" ")
    : null;
  const line =
    onchainLine ??
    (d.quoteCheck?.state === "differ"
      ? t("q.differNote", { n: pctAbs(poolDev) })
      : d.quoteCheck?.state === "confirmed"
        ? t("tok.band.confirmed")
        : d.quoteCheck?.state === "unconfirmed"
          ? t("tok.band.unconfirmed")
          : null);
  const aria = t("tok.band.aria", { q: quoteDev === null ? "—" : pct(quoteDev), p: poolDev === null ? "—" : pct(poolDev), b: pctAbs(band) });
  return (
    <div className="bigband">
      {line && <div className="verdict-line">{line}</div>}
      <div className="scale" role="img" aria-label={aria}>
        <span className="track" />
        <span className="zone" />
        <span className="mid" />
        {rtSeg !== null && <span className="seg routed" style={{ left: `${rtSeg.left}%`, width: `${rtSeg.width}%` }} />}
        {pqSeg !== null && <span className="seg pq" style={{ left: `${pqSeg.left}%`, width: `${pqSeg.width}%` }} />}
        {pp !== null && <span className="pt pool" style={{ left: `${pp}%` }} />}
      </div>
      <div className="legend">
        <span><i className="z" />{t("tok.band.legendZ")}</span>
        {pqSeg !== null && <span><i className="pq" />{t("tok.band.legendPQ")}</span>}
        {rtSeg !== null && <span><i className="rt" />{t("tok.band.legendRT")}</span>}
        <span><i className="p" />{t("tok.band.legendLT")}</span>
      </div>
      {d.judgement && (
        <p className="notes">
          {t("tok.conf", {
            b: pctRange(d.judgement.bandBps),
            min: pctAbs(MIN_BAND_BPS),
            x: d.judgement.exchangeBps === null ? "—" : pctRange(d.judgement.exchangeBps),
            t: d.judgement.timeBps === null ? t("tok.unknown") : pctRange(d.judgement.timeBps),
            age: ageLabel(d.reference?.ageSec),
          })}
        </p>
      )}
    </div>
  );
}

export default function TokenPage({ params }: { params: Promise<{ ticker: string }> }) {
  const tt = useT();
  const { t, d: tr } = tt;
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
  const label = d?.judgement ? (d.sustain?.state === "watching" ? "Watching" : verdictLabel(d.judgement.verdict, d.deviationBps)) : null;
  const poolPriceShown = ref && d && d.poolDeviationBps !== null ? ref.price * (1 + d.poolDeviationBps / 1e4) : null;
  return (
    <main>
      <div className="head-row">
        <h1 translate="no">{decodeURIComponent(ticker)}</h1>
        {d?.name && <span className="dim" translate="no">{d.name}</span>}
        {label && <VerdictChip label={label} checked={d?.quoteCheck?.state === "confirmed" || !!d?.onchain} />}
        <SustainBadge s={d?.sustain} />
        {d?.onchain && <span className="badge onchain" title={t("pq.chip.tip")}>{t("pq.chip")}</span>}
        {d?.quoteCheck?.state === "unconfirmed" && <span className="badge" title={t("q.unconfirmed.tip")}>{t("q.unconfirmed")}</span>}
        <span className="spacer" />
        {d && <a className="btn" href={`/check?token=${encodeURIComponent(d.ticker)}&side=sell&amount=10000`}>{t("tok.check")}</a>}
      </div>
      {notice && (
        <p className="warn">
          {tr(notice)} <button onClick={() => setAttempt((n) => n + 1)}>{t("common.tryAgain")}</button>
        </p>
      )}
      {missing && (
        <p className="warn">
          {tr(missing)} <Link href="/">{t("common.backBoard")}</Link>
        </p>
      )}
      {err && <p className="bad">{t("common.failed", { e: tr(err) })}</p>}
      {!d && !err && !notice && !missing && <p className="dim">{t("tok.loading")}</p>}
      {d && (
        <>
          <p className="sub" title={d.mint}>
            {t("tok.mint")} <span translate="no">{d.mint.slice(0, 8)}…{d.mint.slice(-6)}</span> · <Term t="Multiplier" /> {m ? m.effective.toFixed(5) : "—"}
            {m?.pending && m.next ? (
              <span className="warn"> · <Term t="Next multiplier" /> {t("tok.mult.nextLine", { n: m.next.toFixed(5), t: new Date(m.effectiveAt * 1000).toISOString().slice(0, 16).replace("T", " ") })}</span>
            ) : (
              m && <span> · {t("tok.mult.none")}</span>
            )}
            {" · "}{t("common.updated", { t: hhmm(d.asOf) })}{d.stale && ` ${t("tok.refreshFailed")}`}
          </p>
          {d.comparedAt !== null && ref && (
            <p className="notes" data-testid="compared-at">{t("common.comparedAt", { t: hhmm(d.comparedAt), n: Math.max(0, Math.round((d.asOf - d.comparedAt) / 60)) })}</p>
          )}
          {d.sustain?.state === "watching" && <p className="notes"><WatchNote s={d.sustain} /></p>}
          {d.judgement?.verdict === "not comparable" && d.judgement.why && <p className="warn">{tr(d.judgement.why)}</p>}

          {d.refUnavailable ? (
            <p className="warn">{t("tok.noVerdict")}</p>
          ) : (
            <>
              <div className="cards-row">
                <Stat k={t("tok.card.ref")} v={ref ? usd(ref.price) : "—"} n={t("tok.card.ref.n", { age: ageLabel(ref?.ageSec) })} />
                <Stat
                  k={t("tok.card.poolPrice")}
                  v={poolPriceShown !== null ? usd(poolPriceShown) : "—"}
                  n={t("tok.card.pool.n", { p: d.poolDeviationBps !== null ? pct(d.poolDeviationBps) : d.deviationBps !== null ? pct(d.deviationBps) : "—", t: tr(lastTradeLabel(d.mainLastTrade as never)) })}
                  title={d.comparedAt !== null ? t("tok.card.pool.at", { t: hhmm(d.comparedAt) }) : undefined}
                />
                <PoolQuoteCard d={d} tt={tt} />
                <Stat
                  k={t("tok.card.routed")}
                  v={d.executable?.sell != null && d.executable.buy != null ? `${usd(d.executable.sell)}–${usd(d.executable.buy)}` : "—"}
                  n={d.executable ? t("tok.card.routed.n", { sell: usd(d.executable.sell), buy: usd(d.executable.buy) }) : "—"}
                  title={d.executable?.midDeviationBps != null ? pct(d.executable.midDeviationBps) : undefined}
                  via={viaText(d.executable?.source) ? t("tok.via", { v: viaText(d.executable?.source) as string }) : undefined}
                />
              </div>
              {d.listedRoute === false && <p className="dim">{t("tok.routeNote")}</p>}
              <BigBand d={d} tt={tt} />
              {d.history && <TokenEpisodes episodes={d.history.episodes} />}
              {d.history && <DevChart history={d.history} />}
              <Depth d={d} tt={tt} />
              {d.judgement?.why && <p className="dim">{tr(d.judgement.why)}</p>}
              {d.poolsSameSide && <p className="dim">{t("tok.sameSide", { n: d.poolsSameSide.n, m: d.poolsSameSide.m })}</p>}
            </>
          )}

          <h2>{t("tok.pools")}</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">{t("tok.col.pool")}</th>
                  <th scope="col">{t("tok.col.addr")}</th>
                  <th scope="col">{t("tok.col.dex")}</th>
                  <th scope="col">{t("tok.col.price")}</th>
                  <th scope="col"><Term t="Price per share" /></th>
                  <th scope="col"><Term t="Liquidity" /></th>
                  <th scope="col">{t("tok.col.vol")}</th>
                  <th scope="col"><Term t="Txn (1h)" /></th>
                </tr>
              </thead>
              <tbody>
                {d.pools.map((p) => (
                  <tr key={p.address} className={p.counted ? "" : "dim"}>
                    <td translate="no"><PoolLink address={p.address}>{displayPoolName(p.name, d.mint, t("pool.unnamed"))}</PoolLink></td>
                    <td><CopyAddress address={p.address} label={t("pool.copyAria")} copy={t("pool.copy")} copied={t("pool.copied")} /></td>
                    <td translate="no">{dexName(p.dex)}</td>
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
            {d.poolSpread ? t("tok.spread", { n: d.poolSpread.n, usd: usd(d.poolSpread.usd), pct: pct(d.poolSpread.bps) }) : t("tok.spread.none")}
            {t("tok.spread.tail")}
          </p>

          <h2>{t("tok.sources")}</h2>
          {ref ? (
            <>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">{t("tok.col.market")}</th>
                      <th scope="col">{t("tok.col.p")}</th>
                      <th scope="col">{t("tok.col.vol")}</th>
                      <th scope="col"><Term t="Quote age" /></th>
                    </tr>
                  </thead>
                  <tbody>
                    {ref.components.map((c) => (
                      <tr key={c.market}><td translate="no">{c.market}</td><td>{usd(c.price)}</td><td>{usd(c.volume24h, 0)}</td><td>{c.ageSec}s</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="notes">
                {t("tok.sources.sum", { m: usd(ref.price), lo: usd(ref.min), hi: usd(ref.max), b: pctRange(ref.bandBps), age: ageLabel(ref.ageSec), n: ref.nFresh })}
              </p>
            </>
          ) : (
            <p className="dim">{t("tok.sources.none")}</p>
          )}

          <h2>{t("tok.sell")}</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">{t("tok.col.size")}</th>
                  <th scope="col">{t("chk.receive")}</th>
                  <th scope="col">{t("tok.col.shares")}</th>
                  <th scope="col"><Term t="Price per share" /></th>
                  <th scope="col"><Term t="vs reference price" /></th>
                </tr>
              </thead>
              <tbody>
                <Quote label="$1,000" q={d.quotes.sell1k} note={d.quotes.notes.sell1k} ref0={ref?.price ?? null} tt={tt} />
                <Quote label="$10,000" q={d.quotes.sell10k} note={d.quotes.notes.sell10k} ref0={ref?.price ?? null} tt={tt} />
              </tbody>
            </table>
          </div>
          <p className="notes">{t("tok.quoteNote")}</p>
          <p className="notes">{t("pq.disclaimer")}</p>
        </>
      )}
    </main>
  );
}
