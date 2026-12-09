// 指示 30: 詳細ページの数字を一つにそろえる（表の価格と差・結論の一文・目盛り図・グラフの右端は、同じ観測の同じ値）
import { describe, expect, it } from "vitest";
import { translate } from "@/lib/i18n";
import type { Tr } from "@/lib/episodeText";
import type { HistPoint } from "@/lib/episodes";
import { chartSummary, confLine, endLayout, episodesWithNow, priceTable, quoteSegments, rawNowLine, scaleLabels, scaleLayout, textWidth12, withNow } from "@/lib/readable";

const en: Tr = (k, v) => translate("en", k, v);
const ja: Tr = (k, v) => translate("ja", k, v);
const T0 = 1_796_800_000;
const pt = (t: number, over: Partial<HistPoint> = {}): HistPoint => ({ t, s: "in", dir: 0, dev: 5, band: 20, sell: -10, buy: 22, why: null, ...over }) as HistPoint;

describe("表の価格 ÷ 参照 − 1 = 表の差（±0.01 ポイント）", () => {
  // 写真 421 の値: 参照 357.38、引き戻した Sell_ref・Buy_ref。引き戻す前の値は別
  const ref = 357.38;
  const sell = ref * (1 - 0.0016);
  const buy = ref * (1 + 0.0008);
  const pq = { state: "ok" as const, sellPerShare: sell, buyPerShare: buy, midPerShare: ref, midDeviationBps: 0, raw: { sellPerShare: 356.8, buyPerShare: 357.65, midPerShare: 357.2 } };
  const tbl = priceTable({ refPrice: ref, poolQuote: pq, executable: null, lastPrice: null, lastBps: null });
  it("売り・買いの価格から計算した差が、表示の差と合う", () => {
    for (const r of tbl.rows) {
      const calc = ((r.price as number) / ref - 1) * 100;
      expect(Math.abs(calc - (r.bps as number) / 100)).toBeLessThanOrEqual(0.01);
    }
  });
  it("引き戻す前の値は表に入れず、表の下の 1 行（Pool quote now）にだけ出す", () => {
    expect(tbl.rawNow).toEqual({ sell: 356.8, buy: 357.65 });
    expect(rawNowLine(en, tbl.rawNow, T0)).toMatch(/^Pool quote now: Sell \$356\.80 \/ Buy \$357\.65 \(computed \d\d:\d\d UTC\)$/);
    expect(rawNowLine(ja, tbl.rawNow, T0)).toMatch(/^いまの Pool quote: 売り \$356\.80 \/ 買い \$357\.65（\d\d:\d\d UTC に計算）$/);
  });
  it("引き戻しが 0（raw と同じ）なら出さない", () => {
    const same = priceTable({ refPrice: ref, poolQuote: { ...pq, raw: { sellPerShare: sell, buyPerShare: buy, midPerShare: ref } }, executable: null, lastPrice: null, lastBps: null });
    expect(same.rawNow).toBeNull();
    expect(rawNowLine(en, same.rawNow, T0)).toBeNull();
  });
});

describe("グラフの右端 = 表と同じ観測", () => {
  const base = [pt(T0), pt(T0 + 300), pt(T0 + 600, { sell: -5, buy: 20 })];
  it("表のほうが新しければ、その観測を最新の点として足す", () => {
    const out = withNow(base, { t: T0 + 700, sellBps: -16, buyBps: 8, devBps: -4 });
    expect(out).toHaveLength(4);
    expect(out[3]).toMatchObject({ t: T0 + 700, sell: -16, buy: 8 });
  });
  it("同じ時刻なら置き換える（点を増やさない）。表が古ければ何もしない", () => {
    const same = withNow(base, { t: T0 + 600, sellBps: -16, buyBps: 8, devBps: -4 });
    expect(same).toHaveLength(3);
    expect(same[2]).toMatchObject({ sell: -16, buy: 8 });
    expect(withNow(base, { t: T0, sellBps: 1, buyBps: 2, devBps: 0 })).toHaveLength(3);
    expect(withNow(base, null)).toHaveLength(3);
  });
  it("線の右端の値 = 表の差", () => {
    const segs = quoteSegments(withNow(base, { t: T0 + 700, sellBps: -16, buyBps: 8, devBps: -4 }));
    const last = segs[segs.length - 1].at(-1)!;
    expect([last.sell, last.buy]).toEqual([-16, 8]);
  });
});

describe("継続中の区間の「最大」は現在値より小さくならない", () => {
  const ep = { ticker: "A", dir: 1, startSec: T0, endSec: null, durationSec: 900, maxDevBps: 53, sustained: true, ongoing: true, beforeRecord: false, market: "regular" } as never;
  it("現在値のほうが大きければ現在値にする。向きが違う・終わった区間は変えない", () => {
    expect(episodesWithNow([ep], 60)[0].maxDevBps).toBe(60);
    expect(episodesWithNow([ep], 40)[0].maxDevBps).toBe(53);
    expect(episodesWithNow([ep], -70)[0].maxDevBps).toBe(53);
    expect(episodesWithNow([{ ...(ep as object), ongoing: false } as never], 60)[0].maxDevBps).toBe(53);
  });
});

describe("記録が短いときの要約", () => {
  const t0 = T0;
  const t1 = T0 + 9 * 60;
  it("実際の記録の長さで言い、30 分未満なら末尾に添える", () => {
    expect(chartSummary(en, 6, [], t0, t1, { recordSec: 9 * 60 })).toMatch(/^Since \d\d:\d\d UTC \(9 min of records\): stayed within the band\. Too short to say much\.$/);
    expect(chartSummary(ja, 6, [], t0, t1, { recordSec: 9 * 60 })).toMatch(/^\d\d:\d\d UTC から（記録9分）: 範囲内でした。まだ短く、判断材料にはなりません。$/);
  });
  it("30 分以上・表示期間より短い: 実際の長さだけ。表示期間と同じ長さなら従来の文", () => {
    expect(chartSummary(en, 6, [], t0, t1, { recordSec: 45 * 60 })).not.toContain("Too short");
    expect(chartSummary(en, 2, [], t0, t1, { recordSec: 2 * 3600 })).toBe("Last 2 hours: stayed within the band.");
  });
  it("比べられた観測が無いときは「範囲内」と言わない", () => {
    const s = chartSummary(en, 6, [], t0, t1, { recordSec: 9 * 60, comparable: false });
    expect(s).not.toContain("stayed within");
    expect(s).toContain("no comparison");
  });
});

describe("信頼幅の式に「?」を出さない", () => {
  it("値が無い項は出さず、取引所間の差が無いときは項ごと外す", () => {
    const full = confLine(en, { bandBps: 20, exchangeBps: 5, timeBps: 4 }, 20, "9m 28s");
    expect(full).not.toContain("?");
    const noX = confLine(en, { bandBps: 20, exchangeBps: null, timeBps: 4 }, 20, "9m 28s");
    expect(noX).not.toContain("?");
    expect(noX).not.toContain("—");
    expect(confLine(ja, { bandBps: 20, exchangeBps: null, timeBps: null }, 20, "9分")).not.toContain("?");
  });
});

describe("目盛り図のラベルは参照の線・ほかのラベルと重ならない", () => {
  it("線をまたぐラベルは点のある側へ逃がし、ラベルどうしは 4px 以上離す", () => {
    const x0 = 180;
    const items = [{ x: 178, w: 70 }, { x: 260, w: 70 }];
    const lefts = scaleLabels(items, x0, 358);
    const [a, b] = [lefts[0], lefts[1]];
    expect(a + items[0].w <= x0 - 6 || a >= x0 + 6).toBe(true);
    expect(b + items[1].w <= x0 - 6 || b >= x0 + 6).toBe(true);
    const [lo, hi] = a < b ? [[a, items[0].w], [b, items[1].w]] : [[b, items[1].w], [a, items[0].w]];
    expect(hi[0] - (lo[0] + lo[1])).toBeGreaterThanOrEqual(4);
    expect(Math.max(...lefts.map((l, i) => l + items[i].w))).toBeLessThanOrEqual(358);
  });
});
