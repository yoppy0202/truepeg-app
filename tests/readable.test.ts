// 指示 29: 詳細ページの「いまの価格」カード（結論の一文・3 行の表・目盛り図の軸）と「乖離の動き」グラフ（縦軸・線をつなぐ条件・区間の文字・要約の文）、日本語の数字と単位の空白
import { describe, expect, it } from "vitest";
import { durationText, type Tr } from "@/lib/episodeText";
import type { Episode, HistPoint } from "@/lib/episodes";
import { en as enDict } from "@/lib/i18n/en";
import { ja as jaDict } from "@/lib/i18n/ja";
import { dynJa } from "@/lib/i18n/dyn";
import { hhmm } from "@/lib/format";
import { translate } from "@/lib/i18n";
import { axisPct, chartSummary, conclusionOf, hasPoolQuote, priceTable, quoteSegments, routedLineText, scaleRange, scaleTicks, shadeLabel, shadeSustained, spreadLabels, watchText, yRange, type ConclusionInput } from "@/lib/readable";

const en: Tr = (k, v) => translate("en", k, v);
const ja: Tr = (k, v) => translate("ja", k, v);
const id = (s: string) => s;
const jaD = (s: string) => dynJa(s);

const T0 = Date.UTC(2026, 11, 9, 14, 0, 0) / 1000;
const MIN = 60;

describe("結論の一文（状態ごと・英日）", () => {
  const base: ConclusionInput = { verdict: "in band", sustain: null, deviationBps: 5, poolDeviationBps: 5, bandBps: 20, why: null };
  it("In line", () => {
    expect(conclusionOf(en, id, base, null)).toEqual({ kind: "inline", text: "In line — selling or buying here is within ±0.20% of the reference" });
    expect(conclusionOf(ja, jaD, base, null)?.text).toBe("範囲内 — 売っても買っても参照価格の ±0.20% 以内");
  });
  it("Premium: 続いた時間と、売っても参照より何 % 高いか", () => {
    const c: ConclusionInput = { ...base, verdict: "outside band", sustain: { state: "sustained", sinceSec: T0, durationSec: 90 * MIN }, deviationBps: 47 };
    expect(conclusionOf(en, id, c, null)).toEqual({ kind: "premium", text: "Premium for 1h 30m — even selling here gets 0.47% above the reference" });
    expect(conclusionOf(ja, jaD, c, null)?.text).toBe("割高が1時間30分継続 — ここで売っても参照価格より 0.47% 高い");
  });
  it("Discount", () => {
    const c: ConclusionInput = { ...base, verdict: "outside band", sustain: { state: "sustained", sinceSec: T0, durationSec: 25 * MIN }, deviationBps: -60 };
    expect(conclusionOf(en, id, c, null)).toEqual({ kind: "discount", text: "Discount for 25 min — even buying here costs 0.60% below the reference" });
    expect(conclusionOf(ja, jaD, c, null)?.text).toBe("割安が25分継続 — ここで買っても参照価格より 0.60% 安い");
  });
  it("Watching・Not comparable・Warming up・Pool and quote differ は、既存の注記の文をそのまま一文目に出す", () => {
    const w = { state: "watching" as const, sinceSec: T0, durationSec: 6 * MIN, nearRestart: false };
    expect(conclusionOf(en, id, { ...base, verdict: "outside band", sustain: w }, watchText(en, w))).toEqual({
      kind: "note",
      text: "Outside the band since 14:00 UTC (6 min). Shown as a premium or discount once it has lasted 10 minutes.",
    });
    expect(conclusionOf(ja, jaD, { ...base, verdict: "outside band", sustain: w }, watchText(ja, w))?.text).toContain("14:00 UTC から範囲外です（6分）。10分続いたら");
    expect(conclusionOf(en, id, { ...base, verdict: "not comparable", why: "no reference" }, null)?.text).toBe("no reference");
    expect(conclusionOf(ja, jaD, { ...base, verdict: "not comparable", why: "no reference" }, null)?.text).toBe("参照なし");
    expect(conclusionOf(ja, jaD, { ...base, verdict: "not comparable", why: "warming up" }, null)?.text).toContain("準備中");
    expect(conclusionOf(en, id, { ...base, verdict: "differ", poolDeviationBps: 63 }, null)?.text).toContain("trades 0.63% from the reference");
    expect(conclusionOf(en, id, { ...base, verdict: "outside band", sustain: null }, null)).toBeNull();
  });
});

describe("3 行の表（Pool quote があるとき・無いとき）", () => {
  const pq = { state: "ok" as const, sellPerShare: 99.88, buyPerShare: 100.18, midPerShare: 100.03, midDeviationBps: 3, feeRate: 0.0025 };
  const exe = { sell: 99.9, buy: 100.16 };
  it("Pool quote あり: 価格も差も、参照の時刻に引き戻した値（判定に使う値）。引き戻す前は rawNow に分ける。routed quote は表の下の 1 行", () => {
    const t = priceTable({ refPrice: 100, poolQuote: { ...pq, raw: { sellPerShare: 99.5, buyPerShare: 99.8, midPerShare: 99.65 } }, executable: exe, lastPrice: 100.1, lastBps: 10 });
    expect(t.rows.map((r) => [r.key, r.routed, r.price])).toEqual([["sell", false, 99.88], ["buy", false, 100.18]]);
    expect(t.rawNow).toEqual({ sell: 99.5, buy: 99.8 });
    expect(t.rows[0].bps).toBeCloseTo(-12, 5);
    expect(t.rows[1].bps).toBeCloseTo(18, 5);
    expect(routedLineText(en, t.routedLine as { sellBps: number; buyBps: number })).toBe("Routed quote: Sell −0.10% / Buy +0.16% (not a guaranteed fill)");
    expect(routedLineText(ja, t.routedLine as { sellBps: number; buyBps: number })).toBe("経路見積り: 売り −0.10% / 買い +0.16%（約定の保証ではありません）");
  });
  it("Pool quote 無し: routed quote の値で出し、行名に (routed quote) / （経路見積り）", () => {
    const t = priceTable({ refPrice: 100, poolQuote: { ...pq, state: "unavailable", sellPerShare: null, buyPerShare: null }, executable: exe, lastPrice: 100.1, lastBps: 10 });
    expect(t.rows.map((r) => [r.key, r.routed])).toEqual([["sell", true], ["buy", true]]);
    expect(t.routedLine).toBeNull();
    expect(en("tok.price.sellR")).toBe("Sell (routed quote)");
    expect(ja("tok.price.buyR")).toBe("買うと（経路見積り）");
  });
  it("どちらも無いとき: Last trade / 直近の取引 の 1 行", () => {
    const t = priceTable({ refPrice: 100, poolQuote: null, executable: null, lastPrice: 100.1, lastBps: 10 });
    expect(t.rows).toEqual([{ key: "last", routed: false, price: 100.1, bps: 10 }]);
    expect(en("tok.price.last")).toBe("Last trade");
    expect(ja("tok.price.last")).toBe("直近の取引");
  });
});

describe("目盛り図の軸", () => {
  it("既定は ±max(0.6%, 帯の 3 倍)", () => {
    expect(scaleRange(20, [-12, 18])).toBe(60);
    expect(scaleRange(40, [-12, 18])).toBe(120);
    expect(scaleRange(null, [])).toBe(60);
  });
  it("売り・買いが外に出るときはそこまで広げる（余白 10%、10 単位）", () => {
    expect(scaleRange(20, [-12, 80])).toBe(90);
    expect(scaleRange(20, [-250, 10])).toBe(280);
  });
  it("目盛り: 0 を通り、両側に 2 本以内", () => {
    expect(scaleTicks(60)).toEqual([-50, 0, 50]);
    expect(scaleTicks(120)).toEqual([-100, 0, 100]);
    expect(scaleTicks(300)).toEqual([-200, 0, 200]);
  });
  it("目盛りの文字は符号つきで、末尾の 0 を落とす", () => {
    expect(axisPct(50)).toBe("+0.5%");
    expect(axisPct(-50)).toBe("−0.5%");
    expect(axisPct(0)).toBe("0%");
    expect(axisPct(100)).toBe("+1%");
    expect(axisPct(-250)).toBe("−2.5%");
  });
  it("ラベルが近いとき上下にずらす（最小間隔、順序は入力のまま）", () => {
    const ys = spreadLabels([100, 104], 15);
    expect(ys[1] - ys[0]).toBeGreaterThanOrEqual(15);
    expect(spreadLabels([104, 100], 15)[0]).toBeGreaterThan(spreadLabels([104, 100], 15)[1]);
    expect(spreadLabels([50, 120], 15)).toEqual([50, 120]);
  });
});

const pt = (t: number, over: Partial<HistPoint> = {}): HistPoint => ({ t, s: "in", dir: 0, dev: 10, band: 20, sell: null, buy: null, why: null, ...over });
const q = (t: number, sell = -12, buy = 18, over: Partial<HistPoint> = {}) => pt(t, { sell, buy, ...over });

describe("グラフ: 縦軸・線をつなぐ条件・区間", () => {
  it("縦軸は ±1.0% 固定。外に出るときだけ ±2%・±5%・±10% の段に広げる（銘柄・期間が替わっても同じ）", () => {
    expect(yRange([pt(T0, { dev: 30 }), q(T0 + MIN)])).toBe(100);
    expect(yRange([q(T0, 101, 130)])).toBe(200);
    expect(yRange([q(T0, -201, 0)])).toBe(500);
    expect(yRange([q(T0, 0, 700)])).toBe(1000);
  });

  it("Pool quote を計算した回どうしをつなぐ。観測の間が 20 分を超える・比較不可をはさむところは、つながない", () => {
    const pts = [q(T0), pt(T0 + 5 * MIN), q(T0 + 10 * MIN), q(T0 + 30 * MIN), q(T0 + 51 * MIN), pt(T0 + 55 * MIN, { s: "na", dev: null }), q(T0 + 60 * MIN)];
    const segs = quoteSegments(pts);
    // 計算していない回（T0+5）は飛ばしてつなぐ。ちょうど 20 分はつなぐ、21 分は切る。na をはさんだら切る
    expect(segs.map((s) => s.map((p) => (p.t - T0) / MIN))).toEqual([[0, 10, 30], [51], [60]]);
  });

  it("Pool quote の回が無ければ、プール価格の線を主の線にする", () => {
    expect(hasPoolQuote([pt(T0), pt(T0 + MIN)])).toBe(false);
    expect(hasPoolQuote([pt(T0), q(T0 + MIN)])).toBe(true);
  });

  const ep = (over: Partial<Episode>): Episode => ({ ticker: "A", dir: 1, startSec: T0, endSec: T0 + 90 * MIN, durationSec: 90 * MIN, maxDevBps: 47, sustained: true, ongoing: false, beforeRecord: false, market: "regular", ...over });
  it("背景の色と文字は、10 分以上続いた区間だけ（短い逸脱・Watching は塗らない）", () => {
    const shades = shadeSustained([ep({}), ep({ sustained: false, startSec: T0 + 100 * MIN, endSec: T0 + 105 * MIN, durationSec: 5 * MIN })], T0 - 600, T0 + 200 * MIN);
    expect(shades).toHaveLength(1);
    expect(shadeLabel(en, shades[0], false)).toBe("Premium 1h 30m (Sell up to +0.47%)");
    expect(shadeLabel(ja, shades[0], false)).toBe("割高が継続 1時間30分（売っても最大 +0.47%）");
    expect(shadeLabel(en, shades[0], true)).toBe("Premium 1h 30m");
    expect(shadeLabel(ja, shades[0], true)).toBe("割高 1時間30分");
    const disc = shadeSustained([ep({ dir: -1, maxDevBps: -60, durationSec: 25 * MIN })], T0 - 600, T0 + 200 * MIN)[0];
    expect(shadeLabel(en, disc, false)).toBe("Discount 25 min (Buy down to −0.60%)");
    expect(shadeLabel(ja, disc, false)).toBe("割安が継続 25分（買っても最大 −0.60%）");
    // 続いていれば ongoing / 継続中
    const on = shadeSustained([ep({ endSec: null, ongoing: true })], T0, T0 + 120 * MIN)[0];
    expect(shadeLabel(en, on, false)).toBe("Premium 1h 30m (Sell up to +0.47%, ongoing)");
    expect(shadeLabel(ja, on, false)).toBe("割高が継続 1時間30分（売っても最大 +0.47%・継続中）");
  });
});

describe("グラフの上の要約の一文（0 回・1 回・複数回）", () => {
  const ep = (over: Partial<Episode>): Episode => ({ ticker: "A", dir: 1, startSec: T0, endSec: T0 + 90 * MIN, durationSec: 90 * MIN, maxDevBps: 47, sustained: true, ongoing: false, beforeRecord: false, market: "regular", ...over });
  const brief = (n: number) => Array.from({ length: n }, (_, i) => ep({ sustained: false, startSec: T0 + (100 + i * 10) * MIN, endSec: T0 + (104 + i * 10) * MIN, durationSec: 4 * MIN }));
  const t0 = T0 - 60 * MIN;
  const t1 = T0 + 300 * MIN;

  it("0 回: 範囲内でした。短い逸脱があればその回数も", () => {
    expect(chartSummary(en, 6, [], t0, t1)).toBe("Last 6 hours: stayed within the band.");
    expect(chartSummary(ja, 6, [], t0, t1)).toBe("過去6時間: 範囲内でした。");
    expect(chartSummary(en, 6, brief(2), t0, t1)).toBe("Last 6 hours: no move outside the band lasted 10 minutes. 2 brief moves are not used for the verdict.");
    expect(chartSummary(ja, 6, brief(1), t0, t1)).toBe("過去6時間: 範囲外が10分続いたことはありません。短い逸脱1回は判定に使っていません。");
  });
  it("1 回: 向きと時間", () => {
    expect(chartSummary(en, 6, [ep({}), ...brief(2)], t0, t1)).toBe("Last 6 hours: outside the band for 10+ minutes once (Premium, 1h 30m). 2 brief moves are not used for the verdict.");
    expect(chartSummary(ja, 6, [ep({}), ...brief(2)], t0, t1)).toBe("過去6時間: 範囲外が10分以上続いたのは1回（割高・1時間30分）。短い逸脱2回は判定に使っていません。");
  });
  it("複数回: 古い順に並べる。続いているものは継続中", () => {
    const xs = [ep({ dir: -1, startSec: T0 + 150 * MIN, endSec: null, ongoing: true, durationSec: 25 * MIN }), ep({})];
    expect(chartSummary(en, 6, xs, t0, t1)).toBe("Last 6 hours: outside the band for 10+ minutes 2 times (Premium, 1h 30m; Discount, 25 min, ongoing).");
    expect(chartSummary(ja, 24, xs, t0, t1)).toBe("過去24時間: 範囲外が10分以上続いたのは2回（割高・1時間30分、割安・25分・継続中）。");
  });
  it("表示期間の外の区間は数えない。短い逸脱 1 回は単数形", () => {
    expect(chartSummary(en, 2, [ep({ startSec: T0 - 600 * MIN, endSec: T0 - 500 * MIN })], t0, t1)).toBe("Last 2 hours: stayed within the band.");
    expect(chartSummary(en, 6, brief(1), t0, t1)).toContain("1 brief move is not used");
  });
  it("いま範囲外（Watching）: 現在の状態を先に言い、続いている短い区間は「それ以前」に数えない", () => {
    const cur = ep({ sustained: false, ongoing: true, endSec: null, startSec: T0 + 299 * MIN, durationSec: 0 });
    expect(chartSummary(en, 6, [cur], t0, t1, { recordSec: 40 * MIN, nowOut: { durationSec: 0 } })).toBe("Outside the band right now (<1 min). Before that, since " + hhmm(t1 - 40 * MIN) + " UTC: stayed within the band.");
    expect(chartSummary(ja, 6, [cur], t0, t1, { recordSec: 40 * MIN, nowOut: { durationSec: 0 } })).toBe("いまは範囲外です（1分未満）。それ以前は、" + hhmm(t1 - 40 * MIN) + " UTC から範囲内でした。");
    expect(chartSummary(en, 6, [cur, ...brief(1)], t0, t1, { nowOut: { durationSec: 4 * MIN } })).toBe("Outside the band right now (4 min). Before that, in the last 6 hours: no move outside the band lasted 10 minutes. 1 brief move is not used for the verdict.");
  });
  it("いま範囲外でも、10 分に届いて続いている区間はその区間を数えた通常の文", () => {
    const xs = [ep({ endSec: null, ongoing: true, durationSec: 25 * MIN })];
    expect(chartSummary(en, 6, xs, t0, t1, { nowOut: { durationSec: 25 * MIN } })).toBe("Last 6 hours: outside the band for 10+ minutes once (Premium, 25 min, ongoing).");
  });
});

describe("日本語の数字と単位のあいだは空けない（dur の組み立ては 1 か所）", () => {
  it("分・時間", () => {
    expect(durationText(ja, 25 * MIN)).toBe("25分");
    expect(durationText(ja, 90 * MIN)).toBe("1時間30分");
    expect(durationText(en, 90 * MIN)).toBe("1h 30m");
    expect(`${durationText(ja, 35 * MIN)}と${durationText(ja, 20 * MIN)}`).toBe("35分と20分");
  });
  it("辞書の値（日本語）に「数字または {変数} + 空白 + 分・時間・回・件」が残っていない", () => {
    const bad = Object.entries(jaDict).filter(([, v]) => /[0-9}] (分|時間|回|件)/.test(v));
    expect(bad).toEqual([]);
  });
  it("サーバーの文の訳（dyn）も、同じ", () => {
    for (const s of ["12m ago", "3h ago", "Last trade within 5 minutes", "Last trade within 1 hour", "warming up", "The newest pool was created in the last 7 minutes.", "The 3 newest pools were all created in the last 2 hours.", "5 created in the last 24 hours, 9 in the last 7 days."]) {
      expect(dynJa(s)).not.toMatch(/[0-9}] (分|時間|回|件)/);
    }
    expect(dynJa("12m ago")).toBe("12分前");
    expect(dynJa("3h ago")).toBe("3時間前");
  });
  it("英語・日本語の辞書は同じキーを持つ", () => {
    expect(Object.keys(jaDict).sort()).toEqual(Object.keys(enDict).sort());
  });
});
