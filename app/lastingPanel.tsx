"use client";

import Link from "next/link";
import { useT } from "@/app/i18n";
import { TokenIcon } from "@/app/tokenIcon";
import { durationText } from "@/lib/episodeText";
import { topNumbers, type Lasting } from "@/lib/boardLayout";
import { hhmm, pctAbs } from "@/lib/format";
import type { Board } from "@/lib/types";

/** 冒頭の右のパネル「いま続いている乖離 / Lasting right now」。続いているものがあればいちばん長い 1 件（ほかは件数）、無ければ直近 24 時間（記録の範囲）でいちばん長かった区間、それも無ければ一文。
 *  下段に 3 つの数字（範囲内・観察中・直近 24 時間の区間の数と中央値。中央値は episodeStats の規則どおり 3 件未満なら出さない） */
export function LastingPanel({ board, lasting, iconOf }: { board: Board; lasting: Lasting; iconOf: (ticker: string) => string | undefined }) {
  const { t } = useT();
  const n = topNumbers(board);
  const top = lasting.kind === "none" ? null : lasting.top;
  const kind = top ? t(top.dir > 0 ? "v.premium" : "v.discount") : "";
  const watching = lasting.kind === "none" ? board.rows.filter((r) => r.sustain?.state === "watching").map((r) => ({ ticker: r.ticker, sec: r.sustain?.durationSec ?? 0 })).sort((a, b) => b.sec - a.sec).slice(0, 4) : [];
  const dur = top ? durationText(t, top.durationSec) : "";
  return (
    <section className="lasting" aria-label={t(lasting.kind === "past" ? "board.lasting.past" : "board.lasting.title")} data-testid="lasting-panel">
      <div className="k">{t(lasting.kind === "past" ? "board.lasting.past" : "board.lasting.title")}</div>
      {top ? (
        <div className="lasting-main">
          <TokenIcon ticker={top.ticker} src={iconOf(top.ticker)} size={40} />
          <div className="lasting-text">
            <div className="lasting-head">
              <span translate="no">{top.ticker}</span>{" "}
              <span className={top.dir > 0 ? "prem" : "disc"}>{t(lasting.kind === "now" ? (top.dir > 0 ? "board.lasting.prem" : "board.lasting.disc") : top.dir > 0 ? "board.lasting.premPast" : "board.lasting.discPast", { d: dur })}</span>
            </div>
            <div className="dim lasting-sub">
              {lasting.kind === "now"
                ? t(top.dir > 0 ? "board.lasting.subPrem" : "board.lasting.subDisc", { x: pctAbs(top.gapBps), t: top.sinceSec === null ? "—" : hhmm(top.sinceSec) })
                : t("board.lasting.subPast", { x: pctAbs(top.gapBps), a: top.sinceSec === null ? "—" : hhmm(top.sinceSec), b: top.endSec === null ? "—" : hhmm(top.endSec) })}
              {lasting.kind === "now" && lasting.more > 0 && <span className="more-n"> · {t("board.lasting.more", { n: lasting.more })}</span>}
            </div>
          </div>
          <Link className="btn ghost" href={`/token/${encodeURIComponent(top.ticker)}`}>{t("board.lasting.view")}</Link>
        </div>
      ) : (
        <>
          <p className="lasting-none">{t("board.lasting.none")}</p>
          {watching.length > 0 && (
            <div className="watch-chips" data-testid="watching-chips">
              <span className="k">{t("board.lasting.watching")}</span>
              {watching.map((w) => (
                <Link key={w.ticker} className="wchip" href={`/token/${encodeURIComponent(w.ticker)}`}><span translate="no">{w.ticker}</span> {durationText(t, w.sec)}</Link>
              ))}
            </div>
          )}
        </>
      )}
      <div className="nums">
        <div><div className="num-v">{n.inLine}</div><div className="num-k">{t("board.num.inLine")}</div></div>
        <div><div className="num-v">{n.watching}</div><div className="num-k">{t("board.num.watching")}</div></div>
        <div>
          <div className="num-v">
            {n.episodes === null ? "—" : n.episodes}
            {n.episodes !== null && <span className="num-s"> {t("board.num.times")}{n.medianSec !== null ? ` · ${t("board.num.median", { d: durationText(t, n.medianSec) })}` : ""}</span>}
          </div>
          <div className="num-k">{t("board.num.episodes")}</div>
        </div>
      </div>
    </section>
  );
}
