import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BarChart } from "@/app/barChart";
import { indexAt, nextIndex } from "@/lib/chartNav";
import { newestPools, type FlowPool } from "@/lib/flow";
import { NEWEST_MAX, newestTrend, rateText, sliceAround, spanParts } from "@/lib/flowTrend";
import { pct, usd } from "@/lib/format";
import example from "@/data/brkb_36h.json";

const HOUR = 3600;
// 2026-12-02 10:40 UTC。1 時間の境目からずらして、端の時間が途中になる状況にする
const NOW = Math.floor(1_796_200_000 / HOUR) * HOUR + 40 * 60;
const tickers = new Map([["MSFT", "MSFTx"], ["NVDA", "NVDAx"], ["TSLA", "TSLAx"]]);
const pool = (i: number, o: Partial<FlowPool> = {}): FlowPool => ({
  address: `p${i}`, name: "X / MSFTx", quoteMint: "MSFT", quoteSymbol: "MSFTx", dex: "raydium", reserve: 5000, vol24: 100, createdAt: NOW - 60, ...o,
});
const trendOf = (ps: FlowPool[], now = NOW) => newestTrend(newestPools(ps, tickers, now).newest, now);

describe("指示 18-B: 新しいプールの傾向の集計", () => {
  it("件数・経過時間・1 時間あたり", () => {
    // 5 件を、40 分前・100 分前・100 分前・200 分前・580 分前（= 9h 40m）に作る
    const mins = [40, 100, 100, 200, 580];
    const t = trendOf(mins.map((m, i) => pool(i, { createdAt: NOW - m * 60 })));
    expect(t.count).toBe(5);
    expect(t.spanSec).toBe(580 * 60);
    expect(t.perHour).toBeCloseTo(5 / (580 / 60), 6);
    expect(spanParts(t.spanSec as number)).toEqual({ d: 0, h: 9, m: 40 });
  });

  it("建値の株トークンごとの件数。台帳に無いものは other にまとめる", () => {
    const ps = [
      ...Array.from({ length: 3 }, (_, i) => pool(i, { createdAt: NOW - 60 * (i + 1) })),
      ...Array.from({ length: 2 }, (_, i) => pool(10 + i, { quoteMint: "NVDA", quoteSymbol: "NVDAx", createdAt: NOW - 600 - i })),
      pool(20, { quoteMint: "FAKE", quoteSymbol: "AAPLx", createdAt: NOW - 700 }),
      pool(21, { quoteMint: "FAKE2", quoteSymbol: "GOOGLx", createdAt: NOW - 701 }),
    ];
    const t = trendOf(ps);
    expect(t.quotes).toEqual([{ symbol: "MSFTx", count: 3 }, { symbol: "NVDAx", count: 2 }]);
    expect(t.other).toBe(2);
    expect(t.quotes.reduce((s, q) => s + q.count, 0) + t.other).toBe(t.count);
  });

  it("上位は 6 つまで。あふれた台帳内の銘柄は other に入る", () => {
    const names = ["A", "B", "C", "D", "E", "F", "G", "H"];
    const tk = new Map(names.map((n) => [n, `${n}x`]));
    const ps = names.flatMap((n, k) => Array.from({ length: 8 - k }, (_, j) => pool(k * 10 + j, { quoteMint: n, quoteSymbol: `${n}x`, createdAt: NOW - 60 - j })));
    const t = newestTrend(newestPools(ps, tk, NOW).newest, NOW, 1000);
    expect(t.quotes.map((q) => q.symbol)).toEqual(["Ax", "Bx", "Cx", "Dx", "Ex", "Fx"]);
    expect(t.other).toBe(2 + 1); // G（2 件）と H（1 件）
  });

  it("時間ごとの作成数: UTC の 1 時間ごと。今の時間は partial、件数に満たない（全部取れた）ときの最古の時間は partial でない", () => {
    const base = Math.floor(NOW / HOUR) * HOUR;
    const ps = [pool(1, { createdAt: base + 10 * 60 }), pool(2, { createdAt: base + 5 * 60 }), pool(3, { createdAt: base - 30 * 60 }), pool(4, { createdAt: base - 2 * HOUR - 60 })];
    const t = trendOf(ps);
    expect(t.hourly.map((h) => h.count)).toEqual([1, 0, 1, 2]); // 古い順。空の時間も 0 で入る
    expect(t.hourly.map((h) => h.t)).toEqual([base - 3 * HOUR, base - 2 * HOUR, base - HOUR, base]);
    expect(t.hourly.map((h) => h.partial)).toEqual([false, false, false, true]);
    expect(t.capped).toBe(false);
  });

  it("件数の上限に当たったときは、最古の時間も partial", () => {
    const ps = Array.from({ length: 120 }, (_, i) => pool(i, { createdAt: NOW - 60 - i * 300 }));
    const t = trendOf(ps);
    expect(t.capped).toBe(true);
    expect(t.hourly[0].partial).toBe(true);
    expect(t.hourly[t.hourly.length - 1].partial).toBe(true);
    expect(t.hourly.slice(1, -1).every((h) => !h.partial)).toBe(true);
    expect(t.hourly.reduce((s, h) => s + h.count, 0)).toBe(NEWEST_MAX);
  });

  it("上限は件数（100 件）。期間では切らない: 100 件が 9 時間でも 5 日でも 100 件", () => {
    const dense = Array.from({ length: 140 }, (_, i) => pool(i, { createdAt: NOW - 60 - i * 240 }));
    const sparse = Array.from({ length: 140 }, (_, i) => pool(i, { createdAt: NOW - 60 - i * 4000 }));
    for (const ps of [dense, sparse]) {
      const t = trendOf(ps);
      expect(t.count).toBe(100);
      expect(newestPools(ps, tickers, NOW).newest).toHaveLength(100);
    }
    expect(trendOf(sparse).spanSec).toBe(99 * 4000 + 60);
  });

  it("合計の流動性・24h 出来高と、$1,000 未満の割合", () => {
    const t = trendOf([pool(1, { reserve: 500, vol24: 10 }), pool(2, { reserve: 999, vol24: 20 }), pool(3, { reserve: 1000, vol24: 30 }), pool(4, { reserve: 20_000, vol24: 40 })]);
    expect(t.totalReserve).toBe(22_499);
    expect(t.totalVol24).toBe(100);
    expect(t.lowCount).toBe(2);
    expect(t.lowShare).toBe(0.5);
  });

  it("空・1 件・経過が 1 分未満のとき: 値を作らない", () => {
    expect(trendOf([])).toMatchObject({ count: 0, spanSec: null, perHour: null, lowShare: null, hourly: [] });
    expect(trendOf([pool(1, { createdAt: NOW - 20 })]).perHour).toBeNull();
  });

  it("時間のチャートは最大 48 時間（古い方を切る）", () => {
    const t = trendOf([pool(1, { createdAt: NOW - 100 * HOUR }), pool(2, { createdAt: NOW - 60 })]);
    expect(t.hourly).toHaveLength(48);
  });

  it("1 時間あたりの表示と経過時間の部品", () => {
    expect([rateText(10.4), rateText(10.5), rateText(3.14), rateText(0.96)]).toEqual(["10", "11", "3.1", "1"]);
    expect(spanParts(29 * 60 + 10)).toEqual({ d: 0, h: 0, m: 29 });
    expect(spanParts(3 * 86400 + 5 * HOUR)).toEqual({ d: 3, h: 5, m: 0 });
    expect(spanParts(30)).toEqual({ d: 0, h: 0, m: 1 });
  });
});

describe("指示 18-A: 期間の切り出し（埋め込みデータだけを切る）", () => {
  const hours = example.hours;
  const spike = hours.findIndex((h) => h.t === 1796166000);
  it("36h は全部、12h・6h は出来高が跳ねた時間を含む連続した窓", () => {
    expect(hours).toHaveLength(36);
    expect(sliceAround(36, spike, 36)).toEqual({ start: 0, end: 36 });
    for (const size of [12, 6]) {
      const { start, end } = sliceAround(36, spike, size);
      expect(end - start).toBe(size);
      expect(start).toBeLessThanOrEqual(spike);
      expect(end).toBeGreaterThan(spike);
    }
  });
  it("端でも常に size 本（窓をずらす）。全体より長い size は全部", () => {
    expect(sliceAround(36, 0, 12)).toEqual({ start: 0, end: 12 });
    expect(sliceAround(36, 35, 12)).toEqual({ start: 24, end: 36 });
    expect(sliceAround(5, 2, 12)).toEqual({ start: 0, end: 5 });
  });
});

describe("指示 18-A: キーボードと位置の計算", () => {
  it("→ ← で 1 本ずつ。端で止まる。Home / End。何も選んでいなければ 0 から", () => {
    expect(nextIndex("ArrowRight", 3, 12)).toBe(4);
    expect(nextIndex("ArrowLeft", 3, 12)).toBe(2);
    expect(nextIndex("ArrowLeft", 0, 12)).toBe(0);
    expect(nextIndex("ArrowRight", 11, 12)).toBe(11);
    expect(nextIndex("Home", 7, 12)).toBe(0);
    expect(nextIndex("End", 2, 12)).toBe(11);
    expect(nextIndex("ArrowRight", null, 12)).toBe(1);
    expect(nextIndex("a", 3, 12)).toBeNull();
    expect(nextIndex("ArrowRight", 0, 0)).toBeNull();
  });
  it("位置（タップ・ホバー）から何本目かを出す。左の目盛りと右の余白は外", () => {
    // viewBox 960、左の余白 56、棒の幅 (960-56-12)/36 ≒ 24.78。画面上の幅は 480px（半分）
    const bw = (960 - 56 - 12) / 36;
    const at = (xPx: number) => indexAt(xPx, 100, 480, 960, 56, bw, 36);
    expect(at(100 + 10)).toBeNull(); // 目盛りの上
    expect(at(100 + 28 + 1)).toBe(0);
    expect(at(100 + 28 + 5.5 * bw * 0.5)).toBe(5); // 5 本目の真ん中
    expect(at(100 + 479)).toBeNull(); // 右の余白
    expect(indexAt(0, 0, 0, 960, 56, bw, 36)).toBeNull();
  });
});

describe("指示 18-A: 値の表示（同じ時刻の上下を並べる）と表", () => {
  const view = example.hours.slice(10, 16);
  const html = renderToStaticMarkup(
    createElement(BarChart, {
      length: view.length,
      ariaLabel: "chart",
      hint: "HINT",
      panels: [
        { title: "v", height: 100, ticks: [], frac: () => 0.5, fill: () => "var(--accent)" },
        { title: "d", height: 80, diverging: true, ticks: [], frac: (i: number) => (i % 2 ? -0.3 : 0.3), fill: (i: number) => (view[i].diffBps >= 0 ? "var(--warn)" : "var(--disc)") },
      ],
      describe: (i: number) => `${usd(view[i].volumeUsd, 0)} · ${pct(view[i].diffBps)}`,
      xLabel: () => null,
      table: { summary: "TABLE", head: ["h", "v", "d"], rows: view.map((h) => [String(h.t), usd(h.volumeUsd, 0), pct(h.diffBps)]) },
    }),
  );
  it("何も選んでいない間は、案内を固定の 1 行に出す（グラフの上）", () => {
    expect(html).toMatch(/<p class="chart-value"[^>]*>HINT<\/p>/);
  });
  it("キーボードで入れる（tabindex=0）・グループに名前がある・SVG は読み上げから外す", () => {
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="chart. HINT"');
    expect(html).toContain('<svg');
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
  });
  it("表（details）に、各時間の値が同じ書き方で入る。色はテーマの変数だけ", () => {
    expect(html).toContain("<details");
    expect(html).toContain("TABLE");
    for (const h of view) {
      expect(html).toContain(usd(h.volumeUsd, 0));
      expect(html).toContain(pct(h.diffBps));
    }
    expect(html).not.toMatch(/fill="#/);
    expect(html).toContain('fill="var(--warn)"');
  });
});
