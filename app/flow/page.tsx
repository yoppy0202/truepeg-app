"use client";

import { useEffect, useMemo, useState } from "react";
import { useT } from "@/app/i18n";
import { PoolLink } from "@/app/poolLink";
import { BarChart } from "@/app/barChart";
import { agoText, pct, usd } from "@/lib/format";
import { dexName, displayPoolName } from "@/lib/poolLinks";
import { LOW_LIQUIDITY_USD } from "@/lib/params";
import { limitNotice } from "@/lib/limitNotice";
import { NEWEST_SHOWN, type Flow, type FlowStock } from "@/lib/flow";
import { rateText, sliceAround, spanParts, type NewestTrend } from "@/lib/flowTrend";
import type { Key } from "@/lib/i18n";
import example from "@/data/brkb_36h.json";

type Hour = { t: number; token: number; futures: number; diffBps: number; volumeUsd: number };
const hours = example.hours as Hour[];
/** 出来高が跳ねた時間（2026-12-01 23:00Z）。期間ボタンの 12h / 6h はこの周りを切り出す */
const SPIKE_T = 1796166000;
const PERIODS = [36, 12, 6] as const;
type Period = (typeof PERIODS)[number];
const PERIOD_KEY: Record<Period, Key> = { 36: "flow.per.36", 12: "flow.per.12", 6: "flow.per.6" };

/** UTC の時刻（MM-DD HH:00）。グラフの値の行・表・軸で同じ書き方にする */
const timeText = (sec: number) => new Date(sec * 1000).toISOString().slice(5, 13).replace("T", " ") + ":00";
/** 軸のラベル: 時間だけ（21Z）。最初の棒と 0 時の棒は日付つき（12-02 00Z）。ラベルを出す間隔は棒の数で決める */
const axisText = (sec: number, i: number) => {
  const s = new Date(sec * 1000).toISOString();
  return i === 0 || s.slice(11, 13) === "00" ? `${s.slice(5, 10)} ${s.slice(11, 13)}Z` : `${s.slice(11, 13)}Z`;
};
const axisStep = (n: number) => (n > 24 ? 6 : n > 4 ? 2 : 1);

/** 期間ボタン（36h / 12h / 6h）。BRK.Bx のグラフと新しいプールのグラフの上で同じ作り */
function Seg<T extends string | number>({ label, items, value, onChange }: { label: string; items: { id: T; text: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {items.map((it) => (
        <button key={String(it.id)} type="button" aria-pressed={value === it.id} onClick={() => onChange(it.id)}>{it.text}</button>
      ))}
    </div>
  );
}

/** BRK.Bx, 36 hours: top = hourly volume (log-scale bars), bottom = token minus futures (%). Period buttons only slice the embedded data. */
function Chart() {
  const { t } = useT();
  const [period, setPeriod] = useState<Period>(36);
  const spike = hours.findIndex((h) => h.t === SPIKE_T);
  const { start, end } = sliceAround(hours.length, spike, period);
  const view = hours.slice(start, end);
  const lv = (v: number) => Math.log10(Math.max(v, 1));
  const vmax = Math.max(...hours.map((h) => lv(h.volumeUsd))); // 目盛りは 36 時間全体のまま（期間を変えても高さを比べられる）
  const dmax = 60;
  const label = (v: number) => (v >= 1e6 ? `$${v / 1e6}M` : v >= 1e3 ? `$${v / 1e3}k` : `$${v}`);
  const step = axisStep(view.length);
  return (
    <>
      <Seg label={t("flow.per.label")} items={PERIODS.map((p) => ({ id: p, text: t(PERIOD_KEY[p]) }))} value={period} onChange={setPeriod} />
      <BarChart
        length={view.length}
        ariaLabel={t("flow.chart.aria")}
        hint={t("flow.chart.hint")}
        panels={[
          {
            title: t("flow.chart.vol"),
            height: 140,
            ticks: [1e2, 1e4, 1e6].map((v) => ({ frac: (lv(v) / vmax) * 0.88, label: label(v) })),
            frac: (i) => (lv(view[i].volumeUsd) / vmax) * 0.88, // 上に題の分の余白を残す
            fill: () => "var(--accent)",
            opacity: (i) => (view[i].t >= SPIKE_T ? 0.9 : 0.45),
          },
          {
            title: t("flow.chart.diff"),
            height: 120,
            diverging: true,
            ticks: [
              { frac: 0.5 / (dmax / 100), label: `+0.50%`, dashed: true },
              { frac: 0, label: "0" },
              { frac: -0.5 / (dmax / 100), label: `−0.50%`, dashed: true },
            ],
            frac: (i) => Math.max(-1, Math.min(1, view[i].diffBps / dmax)),
            // 割高側（トークンが先物より高い）= --warn、割安側 = --disc（Light / Dark どちらでも読める色。tests/contrast.test.ts で確認）
            fill: (i) => (view[i].diffBps >= 0 ? "var(--warn)" : "var(--disc)"),
          },
        ]}
        describe={(i) => t("flow.chart.value", { time: timeText(view[i].t), vol: usd(view[i].volumeUsd, 0), diff: pct(view[i].diffBps) })}
        xLabel={(i) => (i % step === 0 ? axisText(view[i].t, i) : null)}
        table={{
          summary: t("flow.chart.table"),
          head: [t("flow.tb.time"), t("flow.tb.vol"), t("flow.tb.token"), t("flow.tb.fut"), t("flow.tb.diff")],
          rows: view.map((h) => [timeText(h.t), usd(h.volumeUsd, 0), usd(h.token, 2), usd(h.futures, 2), pct(h.diffBps)]),
        }}
      />
    </>
  );
}

/** 新しい株建てプールの傾向: 件数・1 時間あたり・建値の株トークン・時間ごとの作成数・合計。取れた範囲（最大 100 件）だけから数えた値 */
function Trend({ trend }: { trend: NewestTrend }) {
  const { t } = useT();
  if (trend.count === 0 || trend.spanSec === null) return null;
  const sp = spanParts(trend.spanSec);
  const span = sp.d > 0 ? t("flow.span.dh", { d: sp.d, h: sp.h }) : sp.h > 0 ? (sp.m > 0 ? t("flow.span.hm", { h: sp.h, m: sp.m }) : t("flow.span.h", { h: sp.h })) : t("flow.span.m", { m: sp.m });
  const rows = [...trend.quotes.map((q) => ({ name: q.symbol, count: q.count, other: false })), ...(trend.other > 0 ? [{ name: t("flow.trend.other"), count: trend.other, other: true }] : [])];
  const top = Math.max(1, ...rows.map((r) => r.count));
  const maxHour = Math.max(1, ...trend.hourly.map((h) => h.count));
  const nh = trend.hourly.length;
  const step = axisStep(nh);
  const hh = (sec: number) => timeText(sec);
  return (
    <section className="trend" aria-label={t("flow.trend.title")}>
      <h3>{t("flow.trend.title")}</h3>
      <p className="trend-line">
        {trend.count === 1 || trend.perHour === null ? t("flow.trend.line1", { n: trend.count, span }) : t("flow.trend.line", { n: trend.count, span, rate: rateText(trend.perHour) })}
      </p>
      <div className="cards-row">
        <div className="stat">
          <div className="k">{t("flow.trend.tot.liq")}</div>
          <div className="v">{usd(trend.totalReserve, 0)}</div>
        </div>
        <div className="stat">
          <div className="k">{t("flow.trend.tot.vol")}</div>
          <div className="v">{usd(trend.totalVol24, 0)}</div>
        </div>
        <div className="stat">
          <div className="k">{t("flow.trend.tot.low")}</div>
          <div className="v">{trend.lowShare === null ? "—" : `${Math.round(trend.lowShare * 100)}%`}</div>
          <div className="n">{t("flow.trend.tot.lowN", { n: trend.lowCount, m: trend.count })}</div>
        </div>
      </div>
      <h4>{t("flow.trend.byQuote")}</h4>
      <ul className="qbars">
        {rows.map((r) => (
          <li key={r.name}>
            <span className="qname" translate={r.other ? undefined : "no"}>{r.name}</span>
            <span className="qbar" aria-hidden="true"><span style={{ width: `${Math.max(2, Math.round((r.count / top) * 100))}%`, opacity: r.other ? 0.45 : 1 }} /></span>
            <span className="qnum">{r.count}</span>
          </li>
        ))}
      </ul>
      <h4>{t("flow.trend.hourly")}</h4>
      <BarChart
        length={nh}
        ariaLabel={t("flow.trend.hourly")}
        hint={t("flow.chart.hint")}
        panels={[
          {
            title: t("flow.trend.axis"),
            height: 110,
            ticks: [{ frac: 0.85, label: String(maxHour) }, { frac: 0, label: "0" }],
            frac: (i) => (trend.hourly[i].count / maxHour) * 0.85, // 上に題の分の余白を残す
            fill: () => "var(--accent)",
            opacity: (i) => (trend.hourly[i].partial ? 0.4 : 0.9),
          },
        ]}
        describe={(i) => t("flow.trend.val", { time: hh(trend.hourly[i].t), n: trend.hourly[i].count }) + (trend.hourly[i].partial ? t("flow.trend.partialTag") : "")}
        xLabel={(i) => (i % step === 0 ? axisText(trend.hourly[i].t, i) : null)}
        table={{
          summary: t("flow.chart.table"),
          head: [t("flow.tb.time"), t("flow.trend.tb.n"), t("flow.trend.tb.note")],
          rows: trend.hourly.map((h) => [hh(h.t), String(h.count), h.partial ? t("flow.trend.partial") : ""]),
        }}
      />
      <p className="notes">{t("flow.trend.legend")}</p>
    </section>
  );
}

type SortKey = "symbol" | "pools" | "reserve" | "vol24" | "ownReserve" | "ratio";
const COLUMNS: { key: SortKey; label: Key }[] = [
  { key: "symbol", label: "flow.c.token" },
  { key: "pools", label: "flow.c.pools" },
  { key: "reserve", label: "flow.c.reserve" },
  { key: "vol24", label: "flow.c.vol" },
  { key: "ownReserve", label: "flow.c.own" },
  { key: "ratio", label: "flow.c.ratio" },
];

export default function FlowPage() {
  const { t, d: tr } = useT();
  const [f, setF] = useState<Flow | null>(null);
  // default: Turnover vs liquidity, largest first (rows without a ratio go last)
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "ratio", dir: -1 });
  const stocks = useMemo(() => {
    if (!f) return [] as FlowStock[];
    const v = (s: FlowStock) => (sort.key === "symbol" ? s.symbol.toLowerCase() : s[sort.key]);
    return [...f.stocks].sort((a, b) => {
      const x = v(a), y = v(b);
      if (x === null && y === null) return b.vol24 - a.vol24;
      if (x === null) return 1; // missing values always last
      if (y === null) return -1;
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir || b.vol24 - a.vol24;
    });
  }, [f, sort]);
  const click = (key: SortKey) => setSort((p) => (p.key === key ? { key, dir: (p.dir * -1) as 1 | -1 } : { key, dir: key === "symbol" ? 1 : -1 }));
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch("/api/flow", { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json();
        if (!alive) return;
        const n = limitNotice(r.status, j, r.headers.get("retry-after"));
        if (n) setNotice(n);
        else if (!r.ok) setErr(j.error ?? `HTTP ${r.status}`);
        else setF(j);
      })
      .catch((e) => alive && setErr((e as Error).message));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <main>
      <h1>{t("flow.title")}</h1>
      <p className="lead">{t("flow.sub")}</p>
      {notice && <p className="warn">{tr(notice)}</p>}
      {err && <p className="bad">{t("common.failed", { e: tr(err) })}</p>}
      {!f && !err && !notice && <p className="dim">{t("flow.loading")}</p>}
      {f && (
        <>
          <h2>{t("flow.byToken")}</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {COLUMNS.map((c) => (
                    <th key={c.key} className="sortable" aria-sort={sort.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
                      <button type="button" onClick={() => click(c.key)}>{t(c.label)}{sort.key === c.key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}</button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stocks.map((s) => (
                  <tr key={s.mint ?? s.symbol}>
                    <td>{s.listed ? <a href={`/token/${encodeURIComponent(s.symbol)}`} translate="no"><strong>{s.symbol}</strong></a> : <span className="dim"><span translate="no">{s.symbol}</span> {s.tracked ? <small>{t("flow.notOnBoard", { r: tr(s.unlistedReason ?? "") })}</small> : <>{t("flow.notRwa")}</>}</span>}</td>
                    <td>{s.pools}</td>
                    <td>{usd(s.reserve, 0)}</td>
                    <td>{usd(s.vol24, 0)}</td>
                    <td>{s.ownReserve === null ? "—" : usd(s.ownReserve, 0)}</td>
                    <td>{s.ratio === null ? "—" : `${s.ratio.toFixed(1)}×`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="notes">
            {t("flow.notNote", { n: f.pages })}{f.stale && t("flow.olderCache")}
          </p>

          <h2>{t("flow.newest")}</h2>
          {f.newest.length === 0 ? (
            <p className="dim">{t("flow.newestFail")}</p>
          ) : (
            <>
              <p className="warn">{t("flow.unvetted")}</p>
              <Trend trend={f.trend} />
              <div className="table-wrap">
                <table>
                  <thead><tr><th scope="col">{t("flow.col.pool")}</th><th scope="col">{t("flow.col.quoted")}</th><th scope="col">{t("flow.col.dex")}</th><th scope="col">{t("flow.col.created")}</th><th scope="col">{t("flow.col.liq")}</th><th scope="col">{t("flow.col.vol")}</th></tr></thead>
                  <tbody>
                    {(showAll ? f.newest : f.newest.slice(0, NEWEST_SHOWN)).map((p) => {
                      const low = p.reserve < LOW_LIQUIDITY_USD;
                      return (
                        <tr key={p.address} className={low ? "dim" : undefined}>
                          <td title={p.address} translate="no"><PoolLink address={p.address}>{displayPoolName(p.name, p.baseMint ?? null, t("pool.unnamed"))}</PoolLink></td>
                          <td translate="no">{p.tracked ? p.quotedIn : <>{p.quotedIn} <small translate="yes">{t("flow.notRwa")}</small></>}</td>
                          <td translate="no">{dexName(p.dex)}</td>
                          <td title={p.createdAt === null ? undefined : new Date(p.createdAt * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC"}>{tr(agoText(p.createdAt, f.asOf))}</td>
                          <td>{usd(p.reserve, 0)}{low && <span className="badge" title={t("flow.lowLiq.tip")}>{t("flow.lowLiq")}</span>}</td>
                          <td>{usd(p.vol24, 0)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {f.newest.length > NEWEST_SHOWN && (
                <p>
                  <button type="button" className="linkbtn" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
                    {showAll ? t("flow.showFewer", { n: NEWEST_SHOWN }) : t("flow.showAll", { n: f.newest.length })}
                  </button>
                </p>
              )}
              <p className="notes">{t("flow.newestNote", { n: f.newest.length, m: f.counts.scanned })}</p>
            </>
          )}
        </>
      )}

      <h2>{t("flow.example")}</h2>
      <Chart />
      <p>{t("flow.exP1")}</p>
      <p className="notes">{t("flow.exSrc")}</p>
    </main>
  );
}
