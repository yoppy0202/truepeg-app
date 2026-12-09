// 区間・統計・グラフの値を、画面の文にする（指示 28 第 2 部）。翻訳関数を受け取る純粋な関数にして、テストできるようにする。
import { hhmm, pct, pctAbs } from "./format";
import type { Episode, EpisodeStats, HistPoint } from "./episodes";
import type { Key } from "./i18n";
import { SUSTAIN_SEC } from "./params";

export type Tr = (key: Key, vars?: Record<string, string | number>) => string;

/** 続いた時間（「25 min」「3h 10m」。日本語は「25 分」「3時間10分」） */
export const durationText = (t: Tr, sec: number): string => {
  const m = Math.max(0, Math.floor(sec / 60));
  if (m < 1) return t("dur.lt1");
  return m >= 60 ? t("dur.hm", { h: Math.floor(m / 60), m: m % 60 }) : t("dur.min", { n: m });
};

const list = (t: Tr, xs: string[]) => (xs.length <= 2 ? xs.join(t("ep.and")) : xs.slice(0, -1).join(", ") + t("ep.and") + xs[xs.length - 1]);

export type StatsText = { title: string; summary: string; breakdown: string[]; note: string };

/** 全体の統計の帯の文。件数が 0 なら「…ありません」、記録が 24 時間に満たなければ「in the last N（since TruePeg last restarted）」 */
export function statsText(t: Tr, s: EpisodeStats): StatsText {
  const title = s.full ? t("ep.title") : t("ep.title.part", { d: durationText(t, s.recordHours * 3600) });
  const parts: string[] = [];
  if (s.count === 0) {
    parts.push(t("ep.none"));
  } else {
    parts.push(t("ep.lasted", { n: s.count, episodes: t(s.count === 1 ? "ep.episode" : "ep.episodes"), k: s.tokens, tokens: t(s.tokens === 1 ? "ep.token" : "ep.tokens") }));
    // 3 件未満のときは中央値を出さず、個々の時間を並べる
    if (s.medianSec !== null && s.shortestSec !== null && s.longestSec !== null) {
      parts.push(t("ep.median", { m: durationText(t, s.medianSec), a: durationText(t, s.shortestSec), b: durationText(t, s.longestSec) }));
    } else if (s.backSec.length > 0) {
      parts.push(t("ep.times", { list: list(t, s.backSec.map((x) => durationText(t, x))) }));
    }
    if (s.ongoing.length > 0) parts.push(s.ongoing.length === 1 ? t("ep.ongoing.one") : t("ep.ongoing.many", { n: s.ongoing.length }));
    if (s.atLeast.length > 0) parts.push(t("ep.atleast", { n: s.atLeast.length, list: list(t, s.atLeast.map((x) => durationText(t, x))) }));
  }
  const breakdown: string[] = [];
  for (const m of s.byMarket) {
    const name = t(m.market === "regular" ? "ep.market.regular" : m.market === "extended" ? "ep.market.extended" : "ep.market.closed");
    breakdown.push(m.medianSec === null ? t("ep.market.line0", { m: name, n: m.count }) : t("ep.market.line", { m: name, n: m.count, d: durationText(t, m.medianSec) }));
  }
  breakdown.push(t("ep.dir", { p: s.premium, d: s.discount }));
  breakdown.push(t("ep.brief", { n: s.brief }));
  if (s.ongoing.length > 0) {
    breakdown.push(t("ep.ongoing.list", { list: s.ongoing.map((o) => t("ep.ongoing.item", { ticker: o.ticker, dir: t(o.dir > 0 ? "v.premium" : "v.discount"), d: durationText(t, o.durationSec) })).join(", ") }));
  }
  return { title, summary: parts.join(t("ep.sep")), breakdown, note: t("ep.note") };
}

/** 1 銘柄の 1 行: 「This token: 2 episodes in the last 24 hours, 18 min and 45 min.」（10 分に届いた区間だけ） */
export function tokenLine(t: Tr, episodes: readonly Episode[]): string {
  const long = episodes.filter((e) => e.sustained).sort((a, b) => a.startSec - b.startSec);
  if (long.length === 0) return t("ep.tok.none");
  const items = long.map((e) => {
    const d = durationText(t, e.durationSec);
    return e.ongoing ? t("ep.item.ongoing", { d }) : e.beforeRecord ? t("ep.item.atleast", { d }) : d;
  });
  return t("ep.tok.sum", { n: long.length, episodes: t(long.length === 1 ? "ep.episode" : "ep.episodes"), list: list(t, items) });
}

/** 区間の 1 行: 「Discount · 12:40–13:25 UTC · 45 min · up to Buy −1.9%」「brief · 14:02–14:06 UTC · 4 min」 */
export function episodeItem(t: Tr, e: Episode): string {
  const a = hhmm(e.startSec);
  const b = e.endSec === null ? t("dev.ep.ongoing") : hhmm(e.endSec);
  const d0 = durationText(t, e.durationSec);
  const d = e.beforeRecord ? t("ep.item.atleast", { d: d0 }) : d0;
  if (!e.sustained) return t("dev.ep.brief", { a, b, d: d0 });
  const side = t(e.dir > 0 ? "dev.side.sell" : "dev.side.buy");
  const base = t("dev.ep.item", { kind: t(e.dir > 0 ? "v.premium" : "v.discount"), a, b, d, side, dev: e.maxDevBps === null ? "—" : pct(e.maxDevBps) });
  return e.beforeRecord ? `${base} · ${t("dev.ep.before")}` : base;
}

/** 点が、どの状態として表示されるか。範囲外は、区間が 10 分に届いたあと（始まりから 10 分以上）だけ Premium / Discount、それまでは Watching（区間が 10 分に届かず終わったものは brief） */
export function pointLabel(t: Tr, p: HistPoint, episodes: readonly Episode[]): string {
  if (p.s === "na") return t("v.na");
  if (p.s === "in") return t("v.inline");
  const e = episodes.find((x) => x.dir === p.dir && x.startSec <= p.t && (x.endSec === null || p.t <= x.endSec));
  if (e && e.sustained && p.t - e.startSec >= SUSTAIN_SEC) return t(p.dir > 0 ? "v.premium" : "v.discount");
  return e && !e.sustained && !e.ongoing ? t("dev.label.brief") : t("v.watching");
}

/** 選んだ点の値を 1 行にした文（グラフの上の固定の 1 行と、読み上げ）: 「15:12 UTC · Sell −0.12% · Buy +0.18% · band ±0.20% · In line」 */
export function pointText(t: Tr, p: HistPoint, episodes: readonly Episode[]): string {
  if (p.s === "na") return t("dev.val.na", { t: hhmm(p.t), why: p.why ?? "—" });
  const label = pointLabel(t, p, episodes);
  const band = p.band === null ? "—" : pctAbs(p.band);
  // Pool quote を計算した回は「Sell・Buy・幅・状態」、無い回は「プール価格の差・幅・状態」
  return p.sell !== null && p.buy !== null
    ? t("dev.val.pq", { t: hhmm(p.t), s: pct(p.sell), b: pct(p.buy), band, label })
    : t("dev.val", { t: hhmm(p.t), dev: p.dev === null ? "—" : pct(p.dev), band, label });
}
