"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useT } from "@/app/i18n";
import { freshness } from "@/lib/boardLayout";
import { marketInfo } from "@/lib/fairvalue";

/** ヘッダーの右に出す「N 秒前に更新 · 米国市場 …」。一覧が最後に読み込めた時刻を入れる（一覧以外のページでは出さない） */
type Ctx = { loadedMs: number | null; setLoadedMs: (v: number | null) => void };
const C = createContext<Ctx>({ loadedMs: null, setLoadedMs: () => undefined });

export function StatusProvider({ children }: { children: React.ReactNode }) {
  const [loadedMs, setLoadedMs] = useState<number | null>(null);
  const v = useMemo(() => ({ loadedMs, setLoadedMs }), [loadedMs]);
  return <C.Provider value={v}>{children}</C.Provider>;
}

export const useStatus = () => useContext(C);

/** 経過の数え方: 更新からの経過はクライアントで数える（1 秒ごと）。60 秒を超えたら点を --muted に */
export function HeaderStatus() {
  const { loadedMs } = useStatus();
  const { t, d } = useT();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (loadedMs === null) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [loadedMs]);
  if (loadedMs === null || now === null) return null;
  const f = freshness(now, loadedMs);
  const mi = marketInfo(now);
  return (
    <div className="status" role="status" data-testid="header-status">
      <span className={f.stale ? "dot stale" : "dot"} aria-hidden="true" />
      {t(f.sec < 5 ? "hdr.now" : "hdr.ago", { n: f.sec })} · {t("hdr.market", { m: d(mi.label) })}
    </div>
  );
}
