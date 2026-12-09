// 指示 28 第 2 部: 区間のまとめ方・統計の数え方・グラフの値の読み上げ・間引き
import { describe, expect, it } from "vitest";
import { attachHistory } from "@/lib/board";
import { RANGES, naSpans, nearest, runs, windowOf } from "@/lib/devChart";
import { shadeSustained, yRange } from "@/lib/readable";
import { episodeItem, pointLabel, pointText, statsText, tokenLine, type Tr } from "@/lib/episodeText";
import { episodesOf, historyOf, sparkOf, statsOf, thin, SPARK_MAX, type Episode, type HistPoint } from "@/lib/episodes";
import { translate } from "@/lib/i18n";
import { ObsStore, type Obs } from "@/lib/sustain";
import type { BoardRow } from "@/lib/types";

// 2026-12-08 15:00 UTC（米国の通常取引時間 = 10:00 ET）
const T0 = Date.UTC(2026, 11, 8, 15, 0, 0) / 1000;
const MIN = 60;
const obs = (t: number, state: Obs["state"], dir: Obs["dir"] = 0, dev: number | null = null, extra: Partial<Obs> = {}): Obs => ({
  t, state, dir, devBps: state === "na" ? null : (dev ?? dir * 80), bandBps: 40, refPrice: 100, poolAtRef: 100.5, sellBps: null, buyBps: null, why: state === "na" ? "warming up" : null, pool: "P", ...extra,
});
const en: Tr = (k, v) => translate("en", k, v);
const ja: Tr = (k, v) => translate("ja", k, v);

describe("episodesOf: 範囲外が続いた区間", () => {
  it("始まり・終わり（範囲内に戻った最初の観測）・向き・続いた時間・いちばん離れたときの差", () => {
    const xs = [obs(T0, "in"), obs(T0 + 5 * MIN, "out", -1, -60), obs(T0 + 15 * MIN, "out", -1, -190), obs(T0 + 25 * MIN, "out", -1, -120), obs(T0 + 30 * MIN, "in")];
    const [e] = episodesOf("A", xs);
    expect(e).toMatchObject({ ticker: "A", dir: -1, startSec: T0 + 5 * MIN, endSec: T0 + 30 * MIN, durationSec: 25 * MIN, maxDevBps: -190, sustained: true, ongoing: false, beforeRecord: false, market: "regular" });
  });

  it("10 分に届かなかったものは brief（sustained = false）。1 回だけの範囲外も brief", () => {
    const xs = [obs(T0, "in"), obs(T0 + 4 * MIN, "out", 1), obs(T0 + 8 * MIN, "out", 1), obs(T0 + 12 * MIN, "in"), obs(T0 + 14 * MIN, "out", 1), obs(T0 + 16 * MIN, "in")];
    const es = episodesOf("A", xs);
    expect(es.map((e) => e.sustained)).toEqual([false, false]);
    expect(es[0]).toMatchObject({ startSec: T0 + 4 * MIN, endSec: T0 + 12 * MIN, durationSec: 8 * MIN });
  });

  it("続いている区間は endSec = null（ongoing）。時間は最新の範囲外の観測まで", () => {
    const [e] = episodesOf("A", [obs(T0, "in"), obs(T0 + 3 * MIN, "out", 1), obs(T0 + 20 * MIN, "out", 1)]);
    expect(e).toMatchObject({ ongoing: true, endSec: null, durationSec: 17 * MIN, sustained: true });
  });

  it("向きが変わったら区間を分ける（Premium → Discount）。前の区間は変わった観測で閉じる", () => {
    const es = episodesOf("A", [obs(T0, "in"), obs(T0 + 2 * MIN, "out", 1), obs(T0 + 14 * MIN, "out", 1), obs(T0 + 16 * MIN, "out", -1)]);
    expect(es).toHaveLength(2);
    expect(es[0]).toMatchObject({ dir: 1, endSec: T0 + 16 * MIN, sustained: true });
    expect(es[1]).toMatchObject({ dir: -1, ongoing: true, sustained: false });
  });

  it("記録の先頭から範囲外だった区間は beforeRecord（記録より前から続いていた可能性）", () => {
    const [e] = episodesOf("A", [obs(T0, "out", 1), obs(T0 + 12 * MIN, "out", 1), obs(T0 + 20 * MIN, "in")]);
    expect(e.beforeRecord).toBe(true);
    expect(episodesOf("A", [obs(T0, "in"), obs(T0 + 5 * MIN, "out", 1)])[0].beforeRecord).toBe(false);
    // 先頭が na（Warming up）だけなら、その次の範囲外も記録の先頭とみなす
    expect(episodesOf("A", [obs(T0, "na"), obs(T0 + 5 * MIN, "out", 1)])[0].beforeRecord).toBe(true);
  });

  it("途中の na（比べられなかった回）は区間を切らない", () => {
    const [e] = episodesOf("A", [obs(T0, "in"), obs(T0 + MIN, "out", 1), obs(T0 + 6 * MIN, "na"), obs(T0 + 12 * MIN, "out", 1), obs(T0 + 15 * MIN, "in")]);
    expect(e).toMatchObject({ sustained: true, durationSec: 14 * MIN });
  });

  it("始まりの市場の状態（米国時間）: 休場・プレマーケット・通常", () => {
    const at = (h: number, m = 0, day = 8) => Date.UTC(2026, 11, day, h, m) / 1000;
    const mk = (s: number) => episodesOf("A", [obs(s, "in"), obs(s + MIN, "out", 1)])[0].market;
    expect(mk(at(15))).toBe("regular"); // 10:00 ET
    expect(mk(at(10))).toBe("extended"); // 05:00 ET
    expect(mk(at(3))).toBe("closed"); // 22:00 ET の前日
    expect(mk(at(15, 0, 6))).toBe("closed"); // 日曜
  });
});

const ep = (over: Partial<Episode>): Episode => ({ ticker: "A", dir: 1, startSec: T0, endSec: T0 + 20 * MIN, durationSec: 20 * MIN, maxDevBps: 100, sustained: true, ongoing: false, beforeRecord: false, market: "regular", ...over });

describe("statsOf: 統計の数え方", () => {
  const NOW = T0 + 24 * 3600;
  it("10 分以上続いた区間だけ数え、brief は別に数える。銘柄の数・向きの数", () => {
    const s = statsOf([ep({ ticker: "A" }), ep({ ticker: "B", dir: -1 }), ep({ ticker: "B", sustained: false, durationSec: 4 * MIN })], T0, NOW);
    expect(s).toMatchObject({ count: 2, tokens: 2, brief: 1, premium: 1, discount: 1, full: true });
  });

  it("終わっていない区間（ongoing）は、戻るまでの時間に入れない。別に数える", () => {
    const s = statsOf([ep({ durationSec: 30 * MIN }), ep({ durationSec: 40 * MIN }), ep({ durationSec: 50 * MIN }), ep({ ticker: "Z", ongoing: true, endSec: null, durationSec: 5 * 3600 })], T0, NOW);
    expect(s.count).toBe(4);
    expect(s.backSec).toEqual([30 * MIN, 40 * MIN, 50 * MIN]);
    expect(s.medianSec).toBe(40 * MIN);
    expect(s.ongoing).toEqual([{ ticker: "Z", dir: 1, durationSec: 5 * 3600 }]);
  });

  it("戻るまでの時間が 3 件未満のときは、中央値・最短・最長を出さない（個々の時間を並べる）", () => {
    const s = statsOf([ep({ durationSec: 18 * MIN }), ep({ durationSec: 45 * MIN })], T0, NOW);
    expect(s.medianSec).toBeNull();
    expect(s.shortestSec).toBeNull();
    expect(s.backSec).toEqual([18 * MIN, 45 * MIN]);
  });

  it("記録の先頭より前から続いていた区間は、at least にして中央値から外す", () => {
    const s = statsOf([ep({ durationSec: 20 * MIN }), ep({ durationSec: 30 * MIN }), ep({ durationSec: 40 * MIN }), ep({ beforeRecord: true, durationSec: 4 * 3600 })], T0, NOW);
    expect(s.medianSec).toBe(30 * MIN);
    expect(s.atLeast).toEqual([4 * 3600]);
  });

  it("市場の状態ごとの件数と中央値（3 件以上のときだけ）", () => {
    const s = statsOf([ep({ market: "extended", durationSec: 12 * MIN }), ep({ market: "extended", durationSec: 14 * MIN }), ep({ market: "extended", durationSec: 40 * MIN }), ep({ market: "closed" })], T0, NOW);
    expect(s.byMarket).toEqual([
      { market: "regular", count: 0, medianSec: null },
      { market: "extended", count: 3, medianSec: 14 * MIN },
      { market: "closed", count: 1, medianSec: null },
    ]);
  });

  it("記録が 24 時間に満たなければ full = false（recordHours = 記録の長さ）", () => {
    const s = statsOf([], T0, T0 + 3 * 3600);
    expect(s).toMatchObject({ full: false, count: 0 });
    expect(s.recordHours).toBeCloseTo(3, 6);
  });
});

describe("統計の文（英語・日本語）", () => {
  const NOW = T0 + 24 * 3600;
  it("仕様の形: 6 episodes lasted 10+ minutes across 4 tokens. Median time back inside the band: …", () => {
    const es = [
      ep({ ticker: "A", durationSec: 12 * MIN }), ep({ ticker: "B", durationSec: 35 * MIN }), ep({ ticker: "C", durationSec: 185 * MIN }), ep({ ticker: "D", durationSec: 20 * MIN }),
      ep({ ticker: "A", ongoing: true, endSec: null, durationSec: 30 * MIN }), ep({ ticker: "B", ongoing: true, endSec: null, durationSec: 50 * MIN }),
    ];
    const s = statsText(en, statsOf(es, T0, NOW));
    expect(s.title).toBe("Episodes in the last 24 hours");
    expect(s.summary).toBe("6 episodes lasted 10+ minutes across 4 tokens. Median time back inside the band: 27 min (shortest 12 min, longest 3h 5m). 2 are still ongoing.");
    expect(s.note).toBe("Past episodes, not a forecast.");
    expect(statsText(ja, statsOf(es, T0, NOW)).summary).toBe("4 銘柄で、10分以上続いた区間が6件ありました。 範囲内に戻るまでの時間の中央値は 27分（最短 12分、最長 3時間5分）。 2件はまだ続いています。");
  });

  it("件数 0 / 記録が 24 時間未満 / 3 件未満", () => {
    expect(statsText(en, statsOf([], T0, NOW)).summary).toBe("No premium or discount has lasted 10 minutes in the recorded period.");
    expect(statsText(en, statsOf([], T0, T0 + 3.5 * 3600)).title).toBe("Episodes in the last 3h 30m (since TruePeg last restarted)");
    expect(statsText(en, statsOf([ep({ durationSec: 18 * MIN }), ep({ ticker: "B", durationSec: 45 * MIN })], T0, NOW)).summary).toBe("2 episodes lasted 10+ minutes across 2 tokens. Time back inside the band: 18 min and 45 min.");
    expect(statsText(en, statsOf([ep({ ongoing: true, endSec: null, durationSec: 15 * MIN })], T0, NOW)).summary).toBe("1 episode lasted 10+ minutes across 1 token. 1 is still ongoing.");
  });

  it("at least の説明は、中央値から外したことを書く", () => {
    const s = statsText(en, statsOf([ep({ beforeRecord: true, durationSec: 4 * 3600 })], T0, NOW)).summary;
    expect(s).toContain("1 started before the record begins (at least 4h 0m) and are left out of the median.");
  });

  it("内訳: 市場の状態・向き・brief・続いているもの", () => {
    const b = statsText(en, statsOf([ep({ market: "extended", durationSec: 12 * MIN }), ep({ ongoing: true, endSec: null, ticker: "Z", durationSec: 90 * MIN }), ep({ sustained: false })], T0, NOW)).breakdown;
    expect(b).toContain("Regular hours: 1");
    expect(b).toContain("Pre-market / After hours: 1");
    expect(b).toContain("Premium 2 · Discount 0");
    expect(b).toContain("Brief (outside the band for under 10 minutes): 1");
    expect(b).toContain("Ongoing: Z Premium for 1h 30m");
  });

  it("この銘柄だけの 1 行", () => {
    expect(tokenLine(en, [ep({ durationSec: 45 * MIN, startSec: T0 + 3600 }), ep({ durationSec: 18 * MIN })])).toBe("This token: 2 episodes in the last 24 hours, 18 min and 45 min.");
    expect(tokenLine(en, [ep({ sustained: false })])).toBe("This token: no episode has lasted 10 minutes in the recorded period.");
    expect(tokenLine(ja, [ep({ durationSec: 18 * MIN })])).toBe("この銘柄: 直近 24時間に1件、18分。");
  });

  it("区間の 1 行: 「Discount · 12:40–13:25 UTC · 45 min · up to Buy −1.9%」「brief · 14:02–14:06 UTC · 4 min」", () => {
    const t12 = Date.UTC(2026, 11, 8, 12, 40) / 1000;
    expect(episodeItem(en, ep({ dir: -1, startSec: t12, endSec: t12 + 45 * MIN, durationSec: 45 * MIN, maxDevBps: -190 }))).toBe("Discount · 12:40–13:25 UTC · 45 min · up to Buy −1.90%");
    expect(episodeItem(en, ep({ sustained: false, startSec: t12, endSec: t12 + 4 * MIN, durationSec: 4 * MIN }))).toBe("brief · 12:40–12:44 UTC · 4 min");
    expect(episodeItem(en, ep({ startSec: t12, endSec: null, ongoing: true, durationSec: 30 * MIN }))).toBe("Premium · 12:40–ongoing UTC · 30 min · up to Sell +1.00%");
    expect(episodeItem(en, ep({ startSec: t12, beforeRecord: true, durationSec: 30 * MIN, endSec: t12 + 30 * MIN }))).toContain("at least 30 min");
    expect(episodeItem(en, ep({ startSec: t12, beforeRecord: true }))).toContain("started before the record begins");
  });
});

describe("グラフ: 点の値の読み上げと計算", () => {
  const pt = (t: number, s: HistPoint["s"], dir: HistPoint["dir"] = 0, over: Partial<HistPoint> = {}): HistPoint => ({ t, s, dir, dev: s === "na" ? null : 25, band: 40, sell: null, buy: null, why: s === "na" ? "warming up" : null, ...over });
  const e = ep({ dir: -1, startSec: T0, endSec: T0 + 30 * MIN, durationSec: 30 * MIN });

  it("範囲外の点は、区間が 10 分に届いたあと（始まりから 10 分以上）だけ Premium / Discount。それまでは Watching", () => {
    expect(pointLabel(en, pt(T0 + 5 * MIN, "out", -1), [e])).toBe("Watching");
    expect(pointLabel(en, pt(T0 + 10 * MIN, "out", -1), [e])).toBe("Discount");
    expect(pointLabel(en, pt(T0 + 20 * MIN, "in"), [e])).toBe("In line");
    expect(pointLabel(en, pt(T0 + 5 * MIN, "out", -1), [ep({ dir: -1, sustained: false, endSec: T0 + 8 * MIN, durationSec: 8 * MIN })])).toBe("Outside the band (brief)");
  });

  it("値の 1 行（指示 29: 時刻・Sell・Buy・幅・状態）。Pool quote が無い回はプール価格の差。比べられなかった回は理由つき。日本語も", () => {
    const p = pt(T0 + 12 * MIN, "out", -1, { dev: -95, band: 40, sell: -80, buy: -120 });
    expect(pointText(en, p, [e])).toBe("15:12 UTC · Sell −0.80% · Buy −1.20% · band ±0.40% · Discount");
    expect(pointText(ja, p, [e])).toBe("15:12 UTC · 売り −0.80% · 買い −1.20% · 幅 ±0.40% · 割安");
    const q = pt(T0, "in", 0, { dev: 10, band: 20 });
    expect(pointText(en, q, [])).toBe("15:00 UTC · Pool +0.10% · band ±0.20% · In line");
    expect(pointText(ja, q, [])).toBe("15:00 UTC · プール +0.10% · 幅 ±0.20% · 範囲内");
    expect(pointText(en, pt(T0, "na"), [])).toBe("15:00 UTC · Not comparable (warming up)");
  });

  it("windowOf: 最新の点から 2h / 6h / 24h。記録がある範囲だけ", () => {
    const pts = Array.from({ length: 50 }, (_, i) => pt(T0 + i * 10 * MIN, "in"));
    expect(RANGES).toEqual([2, 6, 24]);
    expect(windowOf(pts, 2).pts).toHaveLength(13); // 120 分 / 10 分 + 1
    expect(windowOf(pts, 24).pts).toHaveLength(50);
    expect(windowOf([], 6).pts).toEqual([]);
  });

  it("nearest: 位置にいちばん近い点。yRange: 既定は ±1.0% 固定、外に出るときだけ ±2%・±5%・±10%", () => {
    const pts = [pt(T0, "in"), pt(T0 + 100, "in"), pt(T0 + 500, "in")];
    expect(nearest(pts, T0 + 90)).toBe(1);
    expect(nearest(pts, T0 + 400)).toBe(2);
    expect(nearest([], T0)).toBeNull();
    expect(yRange([pt(T0, "in", 0, { dev: 30, band: 40 })])).toBe(100);
    expect(yRange([pt(T0, "in", 0, { dev: 100, band: 40 })])).toBe(100); // ちょうど 1.0% は広げない
    expect(yRange([pt(T0, "out", 1, { dev: 30, band: 40, sell: 110 })])).toBe(200);
    expect(yRange([pt(T0, "out", 1, { dev: 30, band: 40, sell: 210 })])).toBe(500);
    expect(yRange([pt(T0, "out", 1, { dev: 30, band: 40, buy: -510 })])).toBe(1000);
  });

  it("runs: 15 分より空いたところと、値の無い点で線を切る", () => {
    const pts = [pt(T0, "in"), pt(T0 + 5 * MIN, "in"), pt(T0 + 40 * MIN, "in"), pt(T0 + 45 * MIN, "na"), pt(T0 + 50 * MIN, "in")];
    const r = runs(pts, (p) => (p.s === "na" ? null : p.dev));
    expect(r.map((x) => x.length)).toEqual([2, 1, 1]);
  });

  it("naSpans（斜線）・shadeSustained（10 分以上続いた区間だけ背景を塗る）", () => {
    const pts = [pt(T0, "in"), pt(T0 + 5 * MIN, "na"), pt(T0 + 9 * MIN, "in")];
    expect(naSpans(pts, T0 + 9 * MIN)).toEqual([[T0 + 5 * MIN, T0 + 9 * MIN]]);
    expect(shadeSustained([e], T0 - 600, T0 + 20 * MIN)).toEqual([{ a: T0, b: T0 + 20 * MIN, dir: -1, ongoing: false, maxDevBps: 100, durationSec: 30 * MIN }]);
    // 短い逸脱（sustained: false）は塗らない
    expect(shadeSustained([ep({ sustained: false, startSec: T0, endSec: T0 + 6 * MIN, durationSec: 6 * MIN })], T0 - 600, T0 + 20 * MIN)).toEqual([]);
  });
});

describe("間引き・スパークライン・上限", () => {
  it("thin: 最大 max 点。最初と最後は残す", () => {
    const xs = Array.from({ length: 100 }, (_, i) => i);
    const t = thin(xs, SPARK_MAX);
    expect(t).toHaveLength(24);
    expect(t[0]).toBe(0);
    expect(t[23]).toBe(99);
    expect(thin([1, 2, 3], 24)).toEqual([1, 2, 3]);
  });

  it("sparkOf: 直近 2 時間だけ・最大 24 点。比べられなかった回は差・幅が null", () => {
    const xs = Array.from({ length: 90 }, (_, i) => obs(T0 + i * 2 * MIN, i === 89 ? "na" : "in", 0, 10));
    const sp = sparkOf(xs, T0 + 90 * 2 * MIN);
    expect(sp.length).toBeLessThanOrEqual(24);
    expect(sp[0][0]).toBeGreaterThanOrEqual(T0 + 90 * 2 * MIN - 2 * 3600);
    expect(sp[sp.length - 1]).toEqual([T0 + 89 * 2 * MIN, null, null]);
    expect(sp[0][1]).toBe(Math.round((100.5 / 100 - 1) * 1e4));
  });

  it("記録の上限: 1 銘柄 600 点（超えたら古いものから捨てる）。history の点も 600 まで", () => {
    const s = new ObsStore(T0);
    for (let i = 0; i < 700; i++) s.record("A", obs(T0 + i * 60, "in"));
    expect(s.list("A")).toHaveLength(600);
    expect(historyOf("A", s.list("A"), T0 + 700 * 60).points).toHaveLength(600);
  });
});

describe("attachHistory: 一覧の行にスパークライン、全銘柄の区間と統計", () => {
  const row = (ticker: string, pool = "P"): BoardRow => ({ ticker, poolAddress: pool }) as unknown as BoardRow;
  it("プールが替わった銘柄は、古いプールの観測を使わない（線をつなげない）", () => {
    const s = new ObsStore(T0);
    s.record("A", obs(T0, "out", 1, 80, { pool: "P" }));
    s.record("A", obs(T0 + 12 * MIN, "out", 1, 80, { pool: "P" }));
    s.record("B", obs(T0, "in", 0, 5, { pool: "P" }));
    const rows = [row("A", "Q"), row("B")]; // A のメインのプールが Q に替わった
    const r = attachHistory(rows, T0 + 20 * MIN, T0 + 20 * MIN, s);
    expect(rows[0].spark).toBeUndefined();
    expect(rows[1].spark).toHaveLength(1);
    expect(r.episodes).toHaveLength(0);
  });

  it("区間は新しい順。統計は全銘柄から", () => {
    const s = new ObsStore(T0);
    for (const [tk, off] of [["A", 0], ["B", 30]] as const) {
      s.record(tk, obs(T0 + off * MIN, "out", 1));
      s.record(tk, obs(T0 + (off + 12) * MIN, "out", 1));
      s.record(tk, obs(T0 + (off + 20) * MIN, "in"));
    }
    const r = attachHistory([row("A"), row("B")], T0 + 3600, T0 + 3600, s);
    expect(r.episodes.map((e) => e.ticker)).toEqual(["B", "A"]);
    expect(r.stats).toMatchObject({ count: 2, tokens: 2, sinceSec: T0 });
  });
});
