"use client";

import { useEffect, useMemo, useState } from "react";
import { useT } from "@/app/i18n";
import { PoolLink } from "@/app/poolLink";
import { agoText, usd } from "@/lib/format";
import { dexName, displayPoolName } from "@/lib/poolLinks";
import { LOW_LIQUIDITY_USD } from "@/lib/params";
import { limitNotice } from "@/lib/limitNotice";
import { newestSummary, type Flow, type FlowStock } from "@/lib/flow";
import type { Key } from "@/lib/i18n";
import example from "@/data/brkb_36h.json";

type Hour = { t: number; token: number; futures: number; diffBps: number; volumeUsd: number };
const hours = example.hours as Hour[];

/** BRK.Bx, 36 hours: top = hourly volume (log-scale bars), bottom = token minus futures (%) */
function Chart() {
  const { t } = useT();
  const W = 960, pad = { l: 56, r: 12, t: 12, b: 28 }, h1 = 140, h2 = 120, gap = 28;
  const H = pad.t + h1 + gap + h2 + pad.b;
  const n = hours.length;
  const r2 = (v: number) => Math.round(v * 100) / 100; // round so server and browser render identical SVG
  const bw = r2((W - pad.l - pad.r) / n);
  const x = (i: number) => r2(pad.l + i * bw);
  const lv = (v: number) => Math.log10(Math.max(v, 1));
  const vmax = Math.max(...hours.map((h) => lv(h.volumeUsd)));
  const dmax = 60;
  const yv = (v: number) => r2(pad.t + h1 - (lv(v) / vmax) * h1);
  const yd = (d: number) => r2(pad.t + h1 + gap + h2 / 2 - (d / dmax) * (h2 / 2));
  const spike = hours.findIndex((h) => h.t === 1796166000);
  const label = (v: number) => (v >= 1e6 ? `$${v / 1e6}M` : v >= 1e3 ? `$${v / 1e3}k` : `$${v}`);
  return (
    <div className="chart-scroll">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={t("flow.chart.aria")}>
        {[1e2, 1e4, 1e6].map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={yv(v)} y2={yv(v)} stroke="var(--line)" />
            <text x={pad.l - 6} y={yv(v) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{label(v)}</text>
          </g>
        ))}
        {hours.map((h, i) => (
          <rect key={h.t} x={r2(x(i) + 1)} y={yv(h.volumeUsd)} width={r2(bw - 2)} height={r2(pad.t + h1 - yv(h.volumeUsd))} fill="var(--accent)" opacity={i >= spike ? 0.9 : 0.45} />
        ))}
        <text x={pad.l} y={pad.t + 10} fontSize="11" fill="var(--muted)">{t("flow.chart.vol")}</text>
        <line x1={pad.l} x2={W - pad.r} y1={yd(0)} y2={yd(0)} stroke="var(--line)" />
        {[-50, 50].map((d) => (
          <g key={d}>
            <line x1={pad.l} x2={W - pad.r} y1={yd(d)} y2={yd(d)} stroke="var(--line)" strokeDasharray="3 3" />
            <text x={pad.l - 6} y={yd(d) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{d > 0 ? "+" : "−"}{(Math.abs(d) / 100).toFixed(2)}%</text>
          </g>
        ))}
        <text x={pad.l - 6} y={yd(0) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">0</text>
        {hours.map((h, i) => (
          <rect key={h.t} x={r2(x(i) + 1)} y={r2(Math.min(yd(0), yd(h.diffBps)))} width={r2(bw - 2)} height={r2(Math.abs(yd(h.diffBps) - yd(0)))} fill={h.diffBps >= 0 ? "var(--warn)" : "var(--disc)"} />
        ))}
        <text x={pad.l} y={pad.t + h1 + gap - 6} fontSize="11" fill="var(--muted)">{t("flow.chart.diff")}</text>
        {hours.map((h, i) =>
          i % 6 === 0 ? (
            <text key={h.t} x={r2(x(i) + bw / 2)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--muted)">
              {new Date(h.t * 1000).toISOString().slice(5, 13).replace("T", " ")}Z
            </text>
          ) : null,
        )}
      </svg>
    </div>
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
              <p className="sub">{tr(newestSummary(f.counts))}</p>
              <div className="table-wrap">
                <table>
                  <thead><tr><th scope="col">{t("flow.col.pool")}</th><th scope="col">{t("flow.col.quoted")}</th><th scope="col">{t("flow.col.dex")}</th><th scope="col">{t("flow.col.created")}</th><th scope="col">{t("flow.col.liq")}</th><th scope="col">{t("flow.col.vol")}</th></tr></thead>
                  <tbody>
                    {f.newest.map((p) => {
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
