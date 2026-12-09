// 詳細ページの「いまの価格」カードと「乖離の動き」グラフを、読める形にするための計算と文（指示 29）。
// 判定の計算（lib/sustain.ts・lib/withinBand.ts・lib/band.ts）は変えない。ここは見せ方だけ（画面を持たない純粋な関数）。
import type { Episode, HistPoint } from "./episodes";
import { durationText, type Tr } from "./episodeText";
import { hhmm, pct, pctAbs } from "./format";
import { SUSTAIN_SEC } from "./params";
import type { Sustain } from "./sustain";
import type { PoolQuoteView } from "./types";

/** 符号つきで、末尾の 0 を落とした % の目盛り（「+0.5%」「0%」「−1%」）。入力は 1/100 % */
export function axisPct(bps: number): string {
  if (!Number.isFinite(bps) || Math.round(bps) === 0) return "0%";
  const s = (Math.abs(bps) / 100).toFixed(2).replace(/\.?0+$/, "");
  return `${bps > 0 ? "+" : "−"}${s}%`;
}

// ---- 1. 結論の一文 ----

export type ConclusionInput = {
  verdict: "in band" | "outside band" | "differ" | "not comparable" | null;
  sustain: { state: "watching" | "sustained"; sinceSec: number; durationSec: number } | null;
  /** 画面に出している差（bps）。Premium は Sell、Discount は Buy と参照の差 */
  deviationBps: number | null;
  poolDeviationBps: number | null;
  bandBps: number | null;
  /** Not comparable・Warming up の理由（サーバーの英語の文。呼ぶ側が訳す） */
  why: string | null;
};
export type Conclusion = { kind: "inline" | "premium" | "discount" | "note"; text: string };

/** 状態ごとの結論。Watching・Not comparable・Warming up・Pool and quote differ は、既存の注記の文をそのまま一文目に出す */
export function conclusionOf(t: Tr, d: (s: string) => string, c: ConclusionInput, watchText: string | null): Conclusion | null {
  if (c.verdict === "in band") return { kind: "inline", text: t("tok.concl.inline", { band: pctAbs(c.bandBps) }) };
  if (c.verdict === "outside band" && c.sustain?.state === "sustained" && c.deviationBps !== null) {
    const dur = durationText(t, c.sustain.durationSec);
    return c.deviationBps > 0
      ? { kind: "premium", text: t("tok.concl.premium", { dur, x: pctAbs(c.deviationBps) }) }
      : { kind: "discount", text: t("tok.concl.discount", { dur, x: pctAbs(c.deviationBps) }) };
  }
  if (c.verdict === "outside band" && c.sustain?.state === "watching" && watchText) return { kind: "note", text: watchText };
  if (c.verdict === "differ") return { kind: "note", text: t("q.differNote", { n: pctAbs(c.poolDeviationBps) }) };
  if (c.verdict === "not comparable" && c.why) return { kind: "note", text: d(c.why) };
  return null;
}

/** Watching の注記: 「Outside the band since HH:MM UTC (N min). Shown as a premium or discount once it has lasted 10 minutes.」。起動から間もないときは再起動の注を添える */
export function watchText(t: Tr, s: Sustain): string {
  const base = t("watch.note", { t: hhmm(s.sinceSec), n: Math.floor(s.durationSec / 60), m: SUSTAIN_SEC / 60 });
  return s.nearRestart ? `${base} (${t("watch.restart")})` : base;
}

// ---- 2. 3 行の表 ----

export type PriceRow = { key: "sell" | "buy" | "last"; routed: boolean; price: number | null; bps: number | null };
export type PriceTable = { refPrice: number | null; rows: PriceRow[]; routedLine: { sellBps: number | null; buyBps: number | null } | null };

export type TableInput = {
  refPrice: number | null;
  poolQuote: PoolQuoteView | null;
  executable: { sell: number | null; buy: number | null } | null;
  /** 最後の約定（参照と同じ時刻のプール価格）の 1 株あたりの価格と、参照との差 */
  lastPrice: number | null;
  lastBps: number | null;
};

const devOf = (v: number | null | undefined, ref: number | null) => (v && ref ? (v / ref - 1) * 1e4 : null);

/** 表の行を決める。Pool quote があれば売り・買いはそれ（routed quote は表の下の 1 行）。無ければ routed quote の値で（行名に「(routed quote)」）。どちらも無ければ最後の約定の 1 行 */
export function priceTable(i: TableInput): PriceTable {
  const ref = i.refPrice;
  const routed = i.executable && i.executable.sell !== null && i.executable.buy !== null ? { sellBps: devOf(i.executable.sell, ref), buyBps: devOf(i.executable.buy, ref) } : null;
  const pq = i.poolQuote?.state === "ok" && i.poolQuote.sellPerShare !== null && i.poolQuote.buyPerShare !== null ? i.poolQuote : null;
  if (pq) {
    return {
      refPrice: ref,
      rows: [
        { key: "sell", routed: false, price: pq.raw?.sellPerShare ?? pq.sellPerShare, bps: devOf(pq.sellPerShare, ref) },
        { key: "buy", routed: false, price: pq.raw?.buyPerShare ?? pq.buyPerShare, bps: devOf(pq.buyPerShare, ref) },
      ],
      routedLine: routed,
    };
  }
  if (routed && i.executable) {
    return {
      refPrice: ref,
      rows: [
        { key: "sell", routed: true, price: i.executable.sell, bps: routed.sellBps },
        { key: "buy", routed: true, price: i.executable.buy, bps: routed.buyBps },
      ],
      routedLine: null,
    };
  }
  return { refPrice: ref, rows: [{ key: "last", routed: false, price: i.lastPrice, bps: i.lastBps }], routedLine: null };
}

/** 「Routed quote: Sell −0.10% / Buy +0.16% (not a guaranteed fill)」 */
export function routedLineText(t: Tr, r: { sellBps: number | null; buyBps: number | null }): string {
  return t("tok.price.routedLine", { s: pct(r.sellBps), b: pct(r.buyBps) });
}

// ---- 3. 補助の目盛り図の軸 ----

/** 目盛り図の軸の範囲（bps、±）: 既定は ±max(0.6%, 帯の 3 倍)。売り・買いが外に出るときは、そこまで広げる（余白 10%、10 単位に切り上げ） */
export const SCALE_MIN_BPS = 60;
export function scaleRange(bandBps: number | null, values: readonly (number | null | undefined)[]): number {
  const base = Math.max(SCALE_MIN_BPS, (bandBps ?? 0) * 3);
  let m = 0;
  for (const v of values) if (v != null && Number.isFinite(v)) m = Math.max(m, Math.abs(v));
  return m <= base ? base : Math.ceil((m * 1.1) / 10) * 10;
}

const STEPS = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
/** 目盛りの位置（bps）: 0 を通り、範囲の両側に 2 本以内に収まる切りのよい間隔 */
export function scaleTicks(range: number): number[] {
  const step = STEPS.find((s) => range / s <= 2) ?? STEPS[STEPS.length - 1];
  const out: number[] = [];
  for (let v = -Math.floor(range / step) * step; v <= range; v += step) out.push(v);
  return out;
}

// ---- 4. 乖離の動きグラフ ----

/** 縦軸の範囲（bps、±）。既定は ±1.0% に固定（銘柄・期間を替えても同じ）。期間内の値が外に出るときだけ、±2%・±5%・±10% の段に広げる */
export const Y_STEPS = [100, 200, 500, 1000] as const;
export function yRange(pts: readonly HistPoint[]): number {
  let m = 0;
  for (const p of pts) for (const v of [p.dev, p.band, p.sell, p.buy]) if (v !== null && Number.isFinite(v)) m = Math.max(m, Math.abs(v));
  return Y_STEPS.find((s) => s >= m) ?? Math.ceil(m / 1000) * 1000;
}

/** Pool quote を計算した回どうしをつなぐとき、これより空いたら切る（20 分） */
export const QUOTE_GAP_SEC = 20 * 60;
export type QuotePoint = { t: number; sell: number; buy: number };

/** Pool quote を計算した回（sell・buy が両方ある）を、つなぐ組に分ける。切る条件: 観測の間が 20 分を超える、間に比較不可（na）の回がある */
export function quoteSegments(pts: readonly HistPoint[]): QuotePoint[][] {
  const out: QuotePoint[][] = [];
  let cur: QuotePoint[] = [];
  let prevT: number | null = null;
  let naSince = false;
  for (const p of pts) {
    if (p.s === "na") {
      naSince = true;
      continue;
    }
    if (p.sell === null || p.buy === null) continue;
    if (cur.length && (naSince || (prevT !== null && p.t - prevT > QUOTE_GAP_SEC))) {
      out.push(cur);
      cur = [];
    }
    cur.push({ t: p.t, sell: p.sell, buy: p.buy });
    prevT = p.t;
    naSince = false;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** 表示期間のなかに Pool quote の点があるか。無ければ（Pool quote が無いプール）プール価格の線を主の線として描く */
export const hasPoolQuote = (pts: readonly HistPoint[]): boolean => pts.some((p) => p.sell !== null && p.buy !== null);

export type Shade = { a: number; b: number; dir: 1 | -1; ongoing: boolean; maxDevBps: number | null; durationSec: number };

/** 背景に色を付ける区間: 10 分以上続いた区間だけ（短い逸脱・Watching は塗らない）。表示する時間の範囲に切る */
export function shadeSustained(episodes: readonly Episode[], t0: number, t1: number): Shade[] {
  return episodes
    .filter((e) => e.sustained)
    .map((e) => ({ a: Math.max(e.startSec, t0), b: Math.min(e.endSec ?? t1, t1), dir: e.dir, ongoing: e.ongoing, maxDevBps: e.maxDevBps, durationSec: e.durationSec }))
    .filter((s) => s.b > s.a);
}

/** 区間の上の文字: 「Premium 1h 30m (Sell up to +0.47%)」。short = 幅が狭いとき「Premium 25m」まで縮める */
export function shadeLabel(t: Tr, s: Shade, short: boolean): string {
  const d = durationText(t, s.durationSec);
  if (short) return t(s.dir > 0 ? "chart.shade.premShort" : "chart.shade.discShort", { d });
  const dev = s.maxDevBps === null ? "—" : pct(s.maxDevBps);
  return t(s.dir > 0 ? "chart.shade.prem" : "chart.shade.disc", { d, dev, on: s.ongoing ? t("chart.shade.ongoing") : "" });
}

/** 線の右端の直接ラベルを、重ならないように上下にずらす（y は上が小さい。最小間隔 gap）。順序は入力のまま返し、ずらした分は全体の重心が動かないように戻す */
export function spreadLabels(ys: readonly number[], gap: number): number[] {
  if (ys.length === 0) return [];
  const order = ys.map((_, i) => i).sort((a, b) => ys[a] - ys[b]);
  const pos = order.map((i) => ys[i]);
  for (let k = 1; k < pos.length; k++) if (pos[k] - pos[k - 1] < gap) pos[k] = pos[k - 1] + gap;
  const move = (order.reduce((s, i) => s + ys[i], 0) - pos.reduce((s, v) => s + v, 0)) / pos.length;
  const res: number[] = new Array(ys.length);
  order.forEach((i, k) => (res[i] = pos[k] + move));
  return res;
}

// ---- 5. 図の上の要約の一文 ----

/** 表示期間（t0〜t1）に重なる区間を、10 分以上続いたもの（sustained）と短い逸脱（brief）に分けて数える。古い順 */
export function windowEpisodes(episodes: readonly Episode[], t0: number, t1: number): { sustained: Episode[]; brief: Episode[] } {
  const inWin = episodes.filter((e) => e.startSec <= t1 && (e.endSec ?? t1) >= t0).sort((a, b) => a.startSec - b.startSec);
  return { sustained: inWin.filter((e) => e.sustained), brief: inWin.filter((e) => !e.sustained) };
}

/** 「Last 6 hours: outside the band for 10+ minutes once (Premium, 1h 30m). 2 brief moves are not used for the verdict.」 */
export function chartSummary(t: Tr, rangeH: number, episodes: readonly Episode[], t0: number, t1: number): string {
  const { sustained, brief } = windowEpisodes(episodes, t0, t1);
  const head = t("chart.sum.head", { h: rangeH });
  const briefText = brief.length === 0 ? "" : t(brief.length === 1 ? "chart.sum.brief1" : "chart.sum.briefN", { n: brief.length });
  if (sustained.length === 0) return head + t(brief.length === 0 ? "chart.sum.within" : "chart.sum.noneLong") + briefText;
  const items = sustained.map((e) => t("chart.sum.item", { kind: t(e.dir > 0 ? "v.premium" : "v.discount"), d: durationText(t, e.durationSec), on: e.ongoing ? t("chart.sum.ongoing") : "" }));
  const list = items.join(t("chart.sum.sep"));
  return head + t(sustained.length === 1 ? "chart.sum.once" : "chart.sum.times", { n: sustained.length, list }) + briefText;
}
