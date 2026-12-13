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
  const base = t("watch.note", { t: hhmm(s.sinceSec), d: durationText(t, s.durationSec), m: SUSTAIN_SEC / 60 });
  return s.nearRestart ? `${base} (${t("watch.restart")})` : base;
}

// ---- 2. 3 行の表 ----

export type PriceRow = { key: "sell" | "buy" | "last"; routed: boolean; price: number | null; bps: number | null };
export type PriceTable = {
  refPrice: number | null;
  rows: PriceRow[];
  routedLine: { sellBps: number | null; buyBps: number | null } | null;
  /** 引き戻す前の「いまの Pool quote」（Sell・Buy の 1 株あたりドル）。引き戻しが 0 のとき・Pool quote が無いとき null */
  rawNow: { sell: number; buy: number } | null;
};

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
    // 価格も差も、判定に使っている値（参照の時刻に引き戻した Sell_ref・Buy_ref）から作る。価格 ÷ 参照 − 1 = 差 になる。
    // 引き戻す前の「いまの Pool quote」は rawNow に分けて、表の下の 1 行にだけ出す
    const rawNow = pq.raw && pq.raw.sellPerShare != null && pq.raw.buyPerShare != null && (Math.abs(pq.raw.sellPerShare - (pq.sellPerShare as number)) >= 0.005 || Math.abs(pq.raw.buyPerShare - (pq.buyPerShare as number)) >= 0.005) ? { sell: pq.raw.sellPerShare, buy: pq.raw.buyPerShare } : null;
    return {
      refPrice: ref,
      rows: [
        { key: "sell", routed: false, price: pq.sellPerShare, bps: devOf(pq.sellPerShare, ref) },
        { key: "buy", routed: false, price: pq.buyPerShare, bps: devOf(pq.buyPerShare, ref) },
      ],
      routedLine: routed,
      rawNow,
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
      rawNow: null,
    };
  }
  return { refPrice: ref, rows: [{ key: "last", routed: false, price: i.lastPrice, bps: i.lastBps }], routedLine: null, rawNow: null };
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
export const SHORT_RECORD_SEC = 30 * 60;
/** opts.recordSec = 記録の実際の長さ（秒）。表示期間より短いときは「Since HH:MM UTC (9 min of records): …」と実際の長さで言い、30 分未満なら末尾に「Too short to say much.」。
 *  opts.comparable = false（比べられた観測が 1 つも無い）なら、範囲内とは言わない。
 *  opts.nowOut = 最新の観測がいま範囲外（続いている時間 durationSec）。10 分に届いた続いている区間があれば、それを数えた通常の文（「ongoing」つき）。
 *  届いていなければ（Watching）、現在の状態を先に言い、「それ以前」の分は続いている区間を除いて数える */
export function chartSummary(t: Tr, rangeH: number, episodes: readonly Episode[], t0: number, t1: number, opts: { recordSec?: number; comparable?: boolean; nowOut?: { durationSec: number } | null } = {}): string {
  const rec = opts.recordSec ?? rangeH * 3600;
  const partial = rec < rangeH * 3600;
  const tail = rec < SHORT_RECORD_SEC ? t("chart.sum.short") : "";
  const head = partial ? t("chart.sum.headSince", { t: hhmm(t1 - rec), d: durationText(t, rec) }) : t("chart.sum.head", { h: rangeH });
  if (opts.comparable === false) return head + t("chart.sum.nocmp") + tail;
  const watching = opts.nowOut && !episodes.some((e) => e.ongoing && e.sustained);
  if (!opts.nowOut || !watching) return chartSummaryBody(t, head, episodes, t0, t1) + tail;
  const before = partial ? t("chart.sum.beforeSince", { t: hhmm(t1 - rec) }) : t("chart.sum.before", { h: rangeH });
  return t("chart.sum.now", { d: durationText(t, opts.nowOut.durationSec) }) + chartSummaryBody(t, before, episodes.filter((e) => !e.ongoing), t0, t1) + tail;
}

function chartSummaryBody(t: Tr, head: string, episodes: readonly Episode[], t0: number, t1: number): string {
  const { sustained, brief } = windowEpisodes(episodes, t0, t1);
  const briefText = brief.length === 0 ? "" : t(brief.length === 1 ? "chart.sum.brief1" : "chart.sum.briefN", { n: brief.length });
  if (sustained.length === 0) return head + t(brief.length === 0 ? "chart.sum.within" : "chart.sum.noneLong") + briefText;
  const items = sustained.map((e) => t("chart.sum.item", { kind: t(e.dir > 0 ? "v.premium" : "v.discount"), d: durationText(t, e.durationSec), on: e.ongoing ? t("chart.sum.ongoing") : "" }));
  const list = items.join(t("chart.sum.sep"));
  return head + t(sustained.length === 1 ? "chart.sum.once" : "chart.sum.times", { n: sustained.length, list }) + briefText;
}

// ---- 6. 表・目盛り図・グラフの右端を同じ観測にそろえる（指示 30） ----

export type NowObs = { t: number; sellBps: number | null; buyBps: number | null; devBps: number | null };

/** グラフの最新の点を、表と同じ観測（同じ参照の時刻・同じ Sell_ref・Buy_ref）にする。最新の点が同じ時刻なら置き換え、それより古ければ足す。
 *  足した点の状態・幅は、直前の点のものを使う（線と右端のラベルのためだけ） */
export function withNow(points: readonly HistPoint[], now: NowObs | null): HistPoint[] {
  if (!now || now.sellBps === null || now.buyBps === null || points.length === 0) return [...points];
  const last = points[points.length - 1];
  if (now.t < last.t) return [...points];
  const cur: HistPoint = { ...last, t: now.t, s: last.s === "na" ? "in" : last.s, sell: now.sellBps, buy: now.buyBps, dev: last.dev ?? now.devBps, why: null };
  return now.t === last.t ? [...points.slice(0, -1), { ...last, sell: now.sellBps, buy: now.buyBps }] : [...points, cur];
}

/** 続いている区間の「最大」が、現在値より小さくならないようにする（同じ向きで現在値の絶対値が大きければ、現在値にする） */
export function episodesWithNow(episodes: readonly Episode[], devBps: number | null): Episode[] {
  return episodes.map((e) => {
    if (!e.ongoing || devBps === null || Math.sign(devBps) !== e.dir) return e;
    return e.maxDevBps === null || Math.abs(devBps) > Math.abs(e.maxDevBps) ? { ...e, maxDevBps: devBps } : e;
  });
}

/** 「Pool quote now: Sell $… / Buy $… (computed HH:MM UTC)」。引き戻しが 0（rawNow が null）なら出さない */
export function rawNowLine(t: Tr, rawNow: PriceTable["rawNow"], computedAtSec: number | null): string | null {
  if (!rawNow) return null;
  return t("tok.price.rawNow", { s: usdText(rawNow.sell), b: usdText(rawNow.buy), t: computedAtSec === null ? "—" : hhmm(computedAtSec) });
}
const usdText = (x: number) => `$${x.toFixed(2)}`;

/** 信頼幅の式の行。値が無い項は出さない（「± ?」を作らない） */
export function confLine(t: Tr, j: { bandBps: number | null; exchangeBps?: number | null; timeBps?: number | null }, minBps: number, ageText: string): string {
  const range = (v: number) => `± ${pctAbs(v)}`;
  const b = j.bandBps == null ? "—" : range(j.bandBps);
  const min = pctAbs(minBps);
  if (j.exchangeBps == null) return t("tok.conf.nox", { b, min, t: j.timeBps == null ? t("tok.unknown") : range(j.timeBps), age: ageText });
  return t("tok.conf", { b, min, x: range(j.exchangeBps), t: j.timeBps == null ? t("tok.unknown") : range(j.timeBps), age: ageText });
}

/** 12px・太字の文字列の幅のおおよそ（全角 12.5px、半角 7.3px。余白を実測の目安で確保する計算用。画像で実測して確かめる） */
export function textWidth12(s: string): number {
  let w = 0;
  for (const ch of s) w += (ch.codePointAt(0) as number) > 255 ? 12.5 : 7.3;
  return w;
}

/** グラフの右端の直接ラベルの置き場。幅が足りるときは図の右に、いちばん長いラベルが入る余白（padR）を取る。
 *  図の幅が狭い（W < narrowBelow）ときは図の外（図の下の 1 行）へ出し、右の余白は最小にする */
export function endLayout(texts: readonly string[], W: number, narrowBelow = 520): { inside: boolean; padR: number } {
  if (texts.length === 0 || W < narrowBelow) return { inside: false, padR: 14 };
  return { inside: true, padR: Math.ceil(Math.max(...texts.map(textWidth12))) + 8 + 6 };
}

/** 目盛り図の売り・買いのラベルの置き場（入力と同じ順。0 = 上段、1 = 下段）。1 段でラベルどうしを gap 以上離せるなら 1 段。
 *  近すぎて離せないとき（参照の同じ側にあるときも含む）は 2 段にし、先頭（売り）を上段、次（買い）を下段に置く */
export function scaleLayout(items: readonly { x: number; w: number }[], x0: number, maxX: number, zone = 6, gap = 4): { left: number[]; row: number[] } {
  // 点の位置どおりに置いたときの左端（参照の線を避けるだけ）。これで gap を保てないなら、ずらさず 2 段にする
  const nat = items.map((it) => scaleLabels([it], x0, maxX, zone, gap)[0]);
  const order = items.map((_, i) => i).sort((a, b) => nat[a] - nat[b]);
  let ok = true;
  for (let k = 1; k < order.length; k++) if (nat[order[k]] - (nat[order[k - 1]] + items[order[k - 1]].w) < gap) ok = false;
  if (ok || items.length < 2) return { left: scaleLabels(items, x0, maxX, zone, gap), row: items.map(() => 0) };
  return { left: nat, row: items.map((_, i) => (i === 0 ? 0 : 1)) };
}

/** 目盛り図の点のラベルの左端（入力と同じ順）。ラベルは上段に出し、参照の線（x0 ± zone）をまたがない。
 *  線をまたぐときは、点のある側へ逃がす。ラベルどうしは gap 以上離す（重なるときは右へずらし、右端を越えたら全体を左へ戻す） */
export function scaleLabels(items: readonly { x: number; w: number }[], x0: number, maxX: number, zone = 6, gap = 4): number[] {
  const order = items.map((_, i) => i).sort((a, b) => items[a].x - items[b].x);
  const left: number[] = new Array(items.length);
  let edge = -Infinity;
  for (const i of order) {
    const { x, w } = items[i];
    let l = x - w / 2;
    if (l < x0 + zone && l + w > x0 - zone) l = x < x0 ? x0 - zone - w : x0 + zone;
    l = Math.max(l, edge + gap, 2);
    left[i] = l;
    edge = l + w;
  }
  const over = Math.max(...order.map((i) => left[i] + items[i].w)) - maxX;
  return over > 0 ? left.map((l) => Math.max(2, l - over)) : left;
}
