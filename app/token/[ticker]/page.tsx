"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { VerdictChip } from "@/app/chip";
import { SustainBadge } from "@/app/sustain";
import { DevChart, DevNotes } from "@/app/devChart";
import { PriceNow, nowObsOf, pqNote, tableOf } from "@/app/priceNow";
import { useT } from "@/app/i18n";
import { Liq } from "@/app/liq";
import { CopyAddress, PoolLink } from "@/app/poolLink";
import { Term } from "@/app/tip";
import { TokenIcon } from "@/app/tokenIcon";
import { verdictLabel } from "@/lib/band";
import { ageLabel, hhmm, lastTradeLabel, pct, pctAbs, pctRange, usd, usdCompact } from "@/lib/format";
import { limitNotice } from "@/lib/limitNotice";
import { MIN_BAND_BPS } from "@/lib/params";
import { dexName, displayPoolName } from "@/lib/poolLinks";
import { NO_ROUTE_TEXT } from "@/lib/quoteRow";
import { confLine, conclusionOf, watchText } from "@/lib/readable";
import type { SellQuote } from "@/lib/jupiter";
import type { PoolRow, TokenDetail } from "@/lib/detail";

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

/** 「実際に動かせる金額」: 表示されている流動性と、価格を 1% 動かすのに要る金額を、同じ幅の棒 2 本で対比（2 本目は比率どおりの長さ、最小 6px）。深さが計算できないプールは、カードごと「計算できません（理由）」 */
function MoveCard({ d, tt }: { d: TokenDetail; tt: TT }) {
  const { t } = tt;
  const pq = d.poolQuote;
  const w = pq?.state === "ok" ? pq.within1pct : undefined;
  const cell = (s: { usd: number; atLeast: boolean; ends: boolean }) => {
    const v = usd(s.usd, 0);
    return s.atLeast ? t("tok.depth.more", { v }) : s.ends ? t("tok.depth.ends", { v }) : v;
  };
  const reported = d.mainReserve;
  const ratio = w && reported && reported > 0 ? w.usd / reported : null;
  const ok = pq?.state === "ok" && !!pq.depth && !!w;
  return (
    <section className="card" aria-label={t("tok.move.title")} data-testid="move-card">
      <div className="card-head"><h2>{t("tok.move.title")}</h2></div>
      {!ok ? (
        <p className="dim">{t("tok.move.na", { why: pqNote(d, tt) ?? t("tok.move.noDepth") })}</p>
      ) : (
        <>
          <div className="bars">
            <div>
              <div className="k">{t("tok.move.reported")}</div>
              <div className="big">{reported !== null ? usd(reported, 0) : "—"}</div>
              <div className="bar"><div className="bar-fill full" /></div>
            </div>
            <div>
              <div className="k">{t("tok.move.needed")}</div>
              <div className="big warn">{w.atLeast ? t("tok.depth.more", { v: usd(w.usd, 0) }) : usd(w.usd, 0)}</div>
              <div className="bar"><div className="bar-fill need" style={{ width: `${Math.min(100, (ratio ?? 0) * 100)}%` }} /></div>
            </div>
          </div>
          <p className="k">{w.atLeast ? t("tok.move.more", { v: usd(w.usd, 0) }) : ratio !== null ? t("tok.move.ratio", { p: `${(ratio * 100).toFixed(1)}%` }) : t("tok.move.unit")}</p>
          <table className="mini">
            <thead>
              <tr>
                <th scope="col" className="left">{t("tok.depth.col.move")}</th>
                <th scope="col" className="num">{t("tok.depth.col.sell")}</th>
                <th scope="col" className="num">{t("tok.depth.col.buy")}</th>
              </tr>
            </thead>
            <tbody>
              {pq.depth?.map((r) => (
                <tr key={r.pct}>
                  <td className="left">±{r.pct}%</td>
                  <td className="num">{cell(r.sell)}</td>
                  <td className="num">{cell(r.buy)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

const quoteOf = (name: string) => name.split(" / ")[1]?.split(" ")[0] ?? "";

/** 「プール」: 上位 3 件（DEX・相手の通貨・価格・流動性。比較の対象のプールに印）＋「N 件すべて」で全件の表（details。GeckoTerminal へのリンクとアドレスのコピーはその中） */
function PoolsCard({ d, tt }: { d: TokenDetail; tt: TT }) {
  const { t } = tt;
  const sorted: PoolRow[] = [...d.pools].sort((a, b) => Number(b.address === d.poolAddress) - Number(a.address === d.poolAddress) || (b.reserve ?? -1) - (a.reserve ?? -1));
  const top = sorted.slice(0, 3);
  return (
    <section className="card" aria-label={t("tok.pools")}>
      <div className="card-head"><h2>{t("tok.pools")}</h2></div>
      <table className="mini">
        <tbody>
          {top.map((p) => (
            <tr key={p.address}>
              <td className="left">
                <b translate="no">{dexName(p.dex)}</b> <span className="k" translate="no">{quoteOf(p.name)}</span>
                {p.address === d.poolAddress && <span className="k"> · {t("tok.pools.counted")}</span>}
              </td>
              <td className="num">{usd(p.perShare)}</td>
              <td className="num k">{usdCompact(p.reserve)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="k">
        {d.poolSpread ? t("tok.spread", { n: d.poolSpread.n, usd: usd(d.poolSpread.usd), pct: pct(d.poolSpread.bps) }) : t("tok.spread.none")}
      </p>
      <details className="fold-in">
        <summary>{t("tok.pools.all", { n: d.pools.length })}</summary>
        <div className="table-wrap fit">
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
      </details>
    </section>
  );
}

/** 「この銘柄の基本」: 倍率（次の倍率があれば）・ミント（コピー）・参照の古さ・直近の取引・更新時刻 */
function BasicsCard({ d, tt }: { d: TokenDetail; tt: TT }) {
  const { t } = tt;
  const m = d.multiplier;
  return (
    <section className="card" aria-label={t("tok.basics.title")}>
      <div className="card-head"><h2>{t("tok.basics.title")}</h2></div>
      <dl className="basics">
        <dt><Term t="Multiplier" /></dt>
        <dd>
          {m ? m.effective.toFixed(5) : "—"}
          {m?.pending && m.next && <span className="warn"> · {t("tok.mult.nextLine", { n: m.next.toFixed(5), t: new Date(m.effectiveAt * 1000).toISOString().slice(0, 16).replace("T", " ") })}</span>}
        </dd>
        <dt>{t("tok.mint")}</dt>
        <dd translate="no"><CopyAddress address={d.mint} label={t("pool.copyAria")} copy={t("pool.copy")} copied={t("pool.copied")} /></dd>
        <dt>{t("tok.basics.refAge")}</dt>
        <dd>{d.reference ? ageLabel(d.reference.ageSec) : "—"}</dd>
        <dt>{t("tok.basics.last")}</dt>
        <dd>{tt.d(lastTradeLabel(d.mainLastTrade as never))}</dd>
        <dt>{t("tok.basics.updated")}</dt>
        <dd>{hhmm(d.asOf)} UTC{d.stale && ` · ${t("tok.refreshFailed")}`}</dd>
      </dl>
    </section>
  );
}

/** 判定の根拠の注記（プールの売値と買値の間・経路の見積もりのほうが近い など）。下の「この画面の読み方と注意」に置く */
function detailLine(d: TokenDetail, tt: TT): string | null {
  const { t } = tt;
  const fee = d.poolQuote?.state === "ok" && d.poolQuote.feeRate != null ? pctAbs(d.poolQuote.feeRate * 1e4) : "—";
  const onchainLine = d.onchain
    ? [d.onchainNote === "between" ? t("pq.note.between", { fee }) : null, d.onchainNote === "within" ? t("pq.note.within") : null, d.onchainNote === "routed-closer" ? t("pq.note.routedCloser") : null].filter(Boolean).join(" ")
    : null;
  return onchainLine || (d.quoteCheck?.state === "confirmed" ? t("tok.band.confirmed") : d.quoteCheck?.state === "unconfirmed" ? t("tok.band.unconfirmed") : null);
}

/** ページ下の 1 枚: 参照価格の出どころ / 金額別の売りの見積もり / この画面の読み方と注意（注記はここ 1 か所に集める）。<details> 3 つ */
function Folds({ d, tt }: { d: TokenDetail; tt: TT }) {
  const { t, d: tr } = tt;
  const ref = d.reference;
  const line = detailLine(d, tt);
  return (
    <section className="card folds">
      <details>
        <summary>{t("tok.fold.sources")}</summary>
        {ref ? (
          <>
            <div className="table-wrap fit">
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
            <p className="notes">{t("tok.sources.sum", { m: usd(ref.price), lo: usd(ref.min), hi: usd(ref.max), b: pctRange(ref.bandBps), age: ageLabel(ref.ageSec), n: ref.nFresh })}</p>
          </>
        ) : (
          <p className="dim">{t("tok.sources.none")}</p>
        )}
      </details>
      <details>
        <summary>{t("tok.fold.sell")}</summary>
        <div className="table-wrap fit">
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
      </details>
      <details data-testid="read-fold">
        <summary>{t("tok.fold.read")}</summary>
        <div className="read">
          {d.history && <DevNotes history={d.history} />}
          {d.judgement && <p data-testid="conf-line">{confLine(t, d.judgement, MIN_BAND_BPS, ageLabel(d.reference?.ageSec))}</p>}
          {line && <p>{line}</p>}
          {d.judgement?.why && <p>{tr(d.judgement.why)}</p>}
          {d.poolsSameSide && <p>{t("tok.sameSide", { n: d.poolsSameSide.n, m: d.poolsSameSide.m })}</p>}
          {d.listedRoute === false && <p>{t("tok.routeNote")}</p>}
          <p>{t("tok.spread.tail")}</p>
          <p>{t("pq.disclaimer")}</p>
          <p>{t("tok.quoteNote")}</p>
        </div>
      </details>
    </section>
  );
}

/** 読み込み中の骨組み（頭と 2 列のカード。実物と同じ高さにして、レイアウトが跳ねないようにする） */
function DetailSkeleton() {
  return (
    <div aria-busy="true" data-testid="detail-skeleton">
      <div className="detail-grid">
        <div className="detail-col">
          <div className="sk sk-card" style={{ height: 250 }} />
          <div className="sk sk-card" style={{ height: 420 }} />
        </div>
        <div className="detail-col">
          <div className="sk sk-card" style={{ height: 300 }} />
          <div className="sk sk-card" style={{ height: 200 }} />
          <div className="sk sk-card" style={{ height: 180 }} />
        </div>
      </div>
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
  const label = d?.judgement ? (d.sustain?.state === "watching" ? "Watching" : verdictLabel(d.judgement.verdict, d.deviationBps)) : null;
  // 結論の一文（チップの直下）。Watching・Not comparable・Warming up・Pool and quote differ は、既存の注記の文をそのまま出す
  const concl =
    d && !d.refUnavailable && d.judgement
      ? conclusionOf(
          t,
          tr,
          { verdict: d.judgement.verdict, sustain: d.sustain, deviationBps: d.deviationBps, poolDeviationBps: d.poolDeviationBps ?? d.deviationBps, bandBps: d.judgement.bandBps, why: d.judgement.why },
          d.sustain?.state === "watching" ? watchText(t, d.sustain) : null,
        )
      : null;
  const mainPool = d?.pools.find((p) => p.address === d.poolAddress);
  const verified = mainPool?.liquidityState === "onchain";
  const name = decodeURIComponent(ticker);
  return (
    <main>
      <div className="detail-head">
        <TokenIcon ticker={d?.ticker ?? name} src={d?.iconUrl} size={52} />
        <div className="detail-title">
          <div className="head-row">
            <h1 translate="no">{name}</h1>
            {d?.name && <span className="dim" translate="no">{d.name}</span>}
            {label && <VerdictChip label={label} checked={d?.quoteCheck?.state === "confirmed" || !!d?.onchain} />}
            <SustainBadge s={d?.sustain} />
            {verified && <span className="badge onchain" title={t("pq.chip.tip")}>{t("tok.verified")}</span>}
            {d?.quoteCheck?.state === "unconfirmed" && <span className="badge" title={t("q.unconfirmed.tip")}>{t("q.unconfirmed")}</span>}
          </div>
          {d && concl && <p className={`conclusion ${concl.kind}`} data-testid="conclusion">{concl.text}</p>}
        </div>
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
      {!d && !err && !notice && !missing && <DetailSkeleton />}
      {d && (
        <>
          <div className="detail-grid">
            <div className="detail-col">
              {d.refUnavailable ? (
                <section className="card"><p className="warn">{t("tok.noVerdict")}</p></section>
              ) : (
                <>
                  <PriceNow d={d} tt={tt} comparedAt={d.comparedAt !== null && ref ? t("common.comparedAt", { t: hhmm(d.comparedAt), n: Math.max(0, Math.round((d.asOf - d.comparedAt) / 60)) }) : null} />
                  {d.history && <DevChart history={d.history} now={nowObsOf(d, tableOf(d))} />}
                </>
              )}
            </div>
            <div className="detail-col">
              <MoveCard d={d} tt={tt} />
              <PoolsCard d={d} tt={tt} />
              <BasicsCard d={d} tt={tt} />
            </div>
          </div>
          <Folds d={d} tt={tt} />
        </>
      )}
    </main>
  );
}
