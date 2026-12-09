"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { BoardTable, Cards, NotComparable } from "@/app/boardTable";
import { LastingPanel } from "@/app/lastingPanel";
import { useStatus } from "@/app/status";
import { useT } from "@/app/i18n";
import { DEFAULT_SORT, filterCounts, isComparable, lastingOf, matchesFilter, matchesQuery, sortRows, type FilterId, type SortState } from "@/lib/boardLayout";
import { liquidityProgress } from "@/lib/boardView";
import { limitNotice } from "@/lib/limitNotice";
import { hhmm } from "@/lib/format";
import type { Key } from "@/lib/i18n";
import type { Board } from "@/lib/types";

/** 絞り込みのピル。既定は「比較できる」。Differ は 0 でないときだけ出す */
const PILLS: { id: FilterId; key: Key }[] = [
  { id: "comparable", key: "board.f.comparable" },
  { id: "Premium", key: "v.premium" },
  { id: "Discount", key: "v.discount" },
  { id: "Watching", key: "board.f.watching" },
  { id: "In line", key: "board.f.inline" },
  { id: "Differ", key: "v.differShort" },
];

/** 読み込み中の骨組み。実際の表と同じ高さの行を並べて、レイアウトが跳ねないようにする */
function BoardSkeleton() {
  return (
    <div aria-busy="true" data-testid="board-skeleton">
      <div className="sk-table table-wrap board">
        {Array.from({ length: 10 }, (_, i) => (
          <div className="sk-row" key={i}>
            <span className="sk sk-circle" />
            <span className="sk sk-line" style={{ width: 90 }} />
            <span className="sk sk-line" style={{ width: 80 }} />
            <span className="sk sk-line" style={{ width: 60 }} />
            <span className="sk sk-line" style={{ width: 132 }} />
            <span className="sk sk-line" style={{ width: 120 }} />
          </div>
        ))}
      </div>
      <div className="sk-cards">
        {Array.from({ length: 4 }, (_, i) => <div className="sk sk-card" key={i} />)}
      </div>
    </div>
  );
}

export default function Page() {
  const tt = useT();
  const { t } = tt;
  const { setLoadedMs } = useStatus();
  const [board, setBoard] = useState<Board | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterId>("comparable");
  const [sort, setSort] = useState<SortState>(DEFAULT_SORT);
  const [q, setQ] = useState("");

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch("/api/board", { cache: "no-store" });
        const j = await res.json();
        if (!alive) return;
        const n = limitNotice(res.status, j, res.headers.get("retry-after"));
        if (n) setNotice(n); // 直前の一覧はそのまま残す（次の更新で戻る）
        else if (!res.ok) setErr(j.error ?? `HTTP ${res.status}`);
        else {
          setBoard(j);
          setErr(null);
          setNotice(null);
          setLoadedMs(Date.now());
        }
      } catch (e) {
        if (alive) setErr((e as Error).message);
      }
    };
    load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), 60_000);
    return () => {
      alive = false;
      clearInterval(timer);
      setLoadedMs(null);
    };
  }, [setLoadedMs]);

  const searching = q.trim() !== "";
  const counts = useMemo(() => (board ? filterCounts(board.rows) : null), [board]);
  const lasting = useMemo(() => (board ? lastingOf(board.rows, board.episodes) : null), [board]);
  const icons = useMemo(() => new Map((board?.rows ?? []).map((r) => [r.ticker, r.iconUrl])), [board]);
  // 検索中は比較できない銘柄も対象に含める（絞り込みのピルはそのまま効く）
  const shown = useMemo(() => {
    if (!board) return [];
    const rows = board.rows.filter((r) => matchesQuery(r, q) && (searching && filter === "comparable" ? true : matchesFilter(r, filter)));
    return sortRows(rows, sort);
  }, [board, filter, q, sort, searching]);
  const notComparable = useMemo(() => (board && !searching ? sortRows(board.rows.filter((r) => !isComparable(r)), DEFAULT_SORT) : []), [board, searching]);
  const lp = board ? liquidityProgress(board.rows) : null;

  return (
    <main>
      <div className="top-grid">
        <div className="top-text">
          <h1>{t("board.title")}</h1>
          <p className="lead">{t("board.sub")}</p>
        </div>
        {board && lasting ? <LastingPanel board={board} lasting={lasting} iconOf={(k) => icons.get(k)} /> : <div className="lasting sk-panel sk" aria-hidden="true" />}
      </div>
      {notice && <p className="warn">{tt.d(notice)}</p>}
      {err && <p className="bad">{t("common.failed", { e: tt.d(err) })}</p>}
      {!board && !err && <BoardSkeleton />}
      {board && counts && (
        <>
          {board.stale && <p className="warn">{t("board.stale", { t: hhmm(board.asOf) })}</p>}
          {board.warnings.map((w) => <p className="warn" key={w}>{tt.d(w)}</p>)}
          {board.lag && <p className="warn">{t("lag.banner", { n: board.lag.ageMin })}</p>}

          <div className="filters" role="group" aria-label={t("board.filter")}>
            {PILLS.filter((p) => p.id !== "Differ" || counts.Differ > 0).map((p) => (
              <button key={p.id} type="button" className="pill" aria-pressed={filter === p.id} onClick={() => setFilter(p.id)}>
                {t(p.key)} <span className="pill-n">{counts[p.id]}</span>
              </button>
            ))}
            <span className="spacer" />
            <label className="search">
              {t("board.search")}
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("board.search.ph")} />
            </label>
          </div>

          {shown.length > 0 ? (
            <>
              <BoardTable rows={shown} tt={tt} sort={sort} onSort={setSort} />
              <Cards rows={shown} tt={tt} />
            </>
          ) : (
            <p className="dim">{t("board.empty")}</p>
          )}
          <NotComparable rows={notComparable} tt={tt} />

          <p className="notes foot" data-testid="board-foot">
            {lp && (lp.verifying ? t("board.verified.reading", { n: lp.done, m: lp.total }) : t("board.verified", { n: lp.verified, m: lp.total }))}
            {board.comparedAt && <span data-testid="compared-at"> · {t("common.comparedAt", { t: hhmm(board.comparedAt.atSec), n: board.comparedAt.agoMin })}</span>}
          </p>
          {board.notListed.length > 0 && (
            <details className="not-listed">
              <summary>{t("board.notListed", { n: board.notListed.length, m: board.ledgerCount })}</summary>
              <ul>{board.notListed.map((n) => <li key={n.ticker + n.reason}>{n.ticker}: {tt.d(n.reason)}</li>)}</ul>
            </details>
          )}
          <p className="more">
            {t("board.more")} <Link href="/method">{t("nav.method")}</Link>. {t("common.notAdvice")}
          </p>
        </>
      )}
    </main>
  );
}
