import { describe, expect, it } from "vitest";
import { DEFAULT_SORT, depthOf, filterCounts, freshness, lastingOf, legsOf, matchesFilter, matchesQuery, nextSort, reasonCounts, reasonOf, sortRows, topNumbers } from "@/lib/boardLayout";
import { labelOf } from "@/lib/boardView";
import type { Episode } from "@/lib/episodes";
import type { Board, BoardRow } from "@/lib/types";

/** 最小の行（必要な項目だけ。残りは null・false） */
function row(o: Partial<BoardRow> & { ticker: string }): BoardRow {
  return { name: o.ticker, mint: `mint-${o.ticker}`, poolAddress: "", poolName: "", poolPrice: 1, reserveUsd: 100_000, cgReserveUsd: 100_000, liquidityState: "onchain", multiplier: null, perShare: 100, reference: { price: 100, min: 99, max: 101, bandBps: 20, ageSec: 500, markets: [], components: [], nFresh: 5 }, deviationBps: 0, rawDeviationBps: 0, verdict: "in band", why: null, bandBps: 20, exchangeBps: 20, timeBps: 0, refAgeSec: 500, poolLastTrade: "5m", unreliable: false, secondsToChange: null, thinPool: false, thin: false, old: false, tradesH1: 10, ...o } as BoardRow;
}
const sus = (state: "watching" | "sustained", durationSec: number) => ({ state, sinceSec: 1000, durationSec, nearRestart: false });
const prem = (t: string, sec: number, dev = 120) => row({ ticker: t, verdict: "outside band", deviationBps: dev, sustain: sus("sustained", sec) });
const disc = (t: string, sec: number, dev = -120) => row({ ticker: t, verdict: "outside band", deviationBps: dev, sustain: sus("sustained", sec) });
const watch = (t: string) => row({ ticker: t, verdict: "outside band", deviationBps: -80, sustain: sus("watching", 240) });
const nc = (t: string, why: string, o: Partial<BoardRow> = {}) => row({ ticker: t, verdict: "not comparable", deviationBps: null, why, ...o });
const ep = (o: Partial<Episode>): Episode => ({ ticker: "X", dir: -1, startSec: 100, endSec: 2800, durationSec: 2700, maxDevBps: -75, sustained: true, ongoing: false, beforeRecord: false, market: "regular", ...o });

describe("冒頭のパネル（lastingOf）", () => {
  it("続いている Premium / Discount があれば、いちばん長い 1 件と、ほかの件数", () => {
    const l = lastingOf([prem("A", 700), disc("B", 2700), prem("C", 900), row({ ticker: "D" })], []);
    expect(l.kind).toBe("now");
    if (l.kind === "now") {
      expect(l.top.ticker).toBe("B");
      expect(l.top.dir).toBe(-1);
      expect(l.more).toBe(2);
    }
  });
  it("観察中（10分未満）は「続いている」に数えない", () => {
    expect(lastingOf([watch("W"), row({ ticker: "I" })], []).kind).toBe("none");
  });
  it("続いているものが無ければ、記録の中でいちばん長かった終わった区間（過去形）", () => {
    const l = lastingOf([row({ ticker: "I" })], [ep({ ticker: "S", durationSec: 900 }), ep({ ticker: "L", durationSec: 2700 }), ep({ ticker: "O", durationSec: 9000, ongoing: true, endSec: null }), ep({ ticker: "Z", durationSec: 5000, sustained: false })]);
    expect(l.kind).toBe("past");
    if (l.kind === "past") {
      expect(l.top.ticker).toBe("L");
      expect(l.top.endSec).toBe(2800);
    }
  });
  it("それも無ければ none（記録の中で 10 分以上続いた割高・割安はありません）", () => {
    expect(lastingOf([], undefined).kind).toBe("none");
    expect(lastingOf([], [ep({ sustained: false })]).kind).toBe("none");
  });
});

describe("下段の 3 つの数字（topNumbers）", () => {
  const board = (stats: Partial<Board["episodeStats"]> & { sinceSec: number | null }) => ({ rows: [row({ ticker: "A" }), row({ ticker: "B" }), watch("W")], episodeStats: { recordHours: 24, full: true, count: 5, tokens: 3, brief: 0, ongoing: [], backSec: [], medianSec: 1500, shortestSec: 1, longestSec: 2, atLeast: [], byMarket: [], premium: 2, discount: 3, ...stats } }) as unknown as Board;
  it("範囲内・観察中・区間の数と中央値", () => {
    expect(topNumbers(board({ sinceSec: 10 }))).toEqual({ inLine: 2, watching: 1, episodes: 5, medianSec: 1500 });
  });
  it("中央値は episodeStats の規則どおり（3 件未満は null のまま）", () => {
    expect(topNumbers(board({ sinceSec: 10, medianSec: null })).medianSec).toBeNull();
  });
  it("記録が無ければ区間の数も出さない", () => {
    expect(topNumbers(board({ sinceSec: null })).episodes).toBeNull();
  });
});

describe("ピルの件数・絞り込み・検索", () => {
  const rows = [prem("A", 700), disc("B", 900), watch("W"), row({ ticker: "I" }), nc("N", "thin pool (reserves under $50k)"), row({ ticker: "T", name: "Tesla" })];
  it("比較できる = 比較不可以外すべて", () => {
    const c = filterCounts(rows);
    expect(c.comparable).toBe(5);
    expect(c.notComparable).toBe(1);
    expect(c.Premium + c.Discount + c.Watching + c["In line"] + c.Differ).toBe(5);
  });
  it("既定のピル（比較できる）は比較不可を含まない。比較不可は検索（名前・ティッカー）で別に拾う", () => {
    expect(matchesFilter(nc("N", "x"), "comparable")).toBe(false);
    expect(matchesFilter(prem("A", 700), "comparable")).toBe(true);
    expect(matchesQuery(rows[5], "tesla")).toBe(true);
    expect(matchesQuery(rows[4], "n")).toBe(true);
    expect(matchesQuery(rows[4], "zzz")).toBe(false);
  });
});

describe("並び（sortRows）", () => {
  it("既定: 続いている乖離（長い順）→ 観察中 → それ以外を流動性の大きい順", () => {
    const rows = [row({ ticker: "SMALL", reserveUsd: 10_000 }), watch("W"), prem("P1", 700), row({ ticker: "BIG", reserveUsd: 900_000 }), disc("P2", 2000)];
    expect(sortRows(rows, DEFAULT_SORT).map((r) => r.ticker)).toEqual(["P2", "P1", "W", "BIG", "SMALL"]);
  });
  it("値の列は降順・昇順で並び、値が無い行は向きによらず末尾", () => {
    const withQuote = (t: string, sell: number, buy: number) => row({ ticker: t, poolQuote: { state: "ok", sellPerShare: sell, buyPerShare: buy, midPerShare: null, midDeviationBps: null } });
    const rows = [withQuote("A", 99, 101), withQuote("B", 98, 100), nc("N", "no reference"), withQuote("C", 99.5, 102)];
    expect(sortRows(rows, { key: "buy", dir: "desc" }).map((r) => r.ticker)).toEqual(["C", "A", "B", "N"]);
    expect(sortRows(rows, { key: "buy", dir: "asc" }).map((r) => r.ticker)).toEqual(["B", "A", "C", "N"]);
  });
  it("見出しのクリック: 降順 → 昇順 → 既定", () => {
    const a = nextSort(DEFAULT_SORT, "sell");
    expect(a).toEqual({ key: "sell", dir: "desc" });
    const b = nextSort(a, "sell");
    expect(b).toEqual({ key: "sell", dir: "asc" });
    expect(nextSort(b, "sell")).toEqual(DEFAULT_SORT);
  });
});

describe("売ると・買うと・深さ", () => {
  it("Pool quote があればその売値・買値と参照の差。無い行は 1 つの値だけ（single）", () => {
    const a = legsOf(row({ ticker: "A", poolQuote: { state: "ok", sellPerShare: 99.86, buyPerShare: 100.1, midPerShare: null, midDeviationBps: null } }));
    expect(Math.round(a.sell as number)).toBe(-14);
    expect(Math.round(a.buy as number)).toBe(10);
    expect(a.single).toBeNull();
    const b = legsOf(row({ ticker: "B", deviationBps: 25 }));
    expect(b).toEqual({ sell: null, buy: null, single: 25 });
  });
  it("比較できない行は値を出さない", () => {
    expect(legsOf(nc("N", "no reference"))).toEqual({ sell: null, buy: null, single: null });
  });
  it("深さ: Pool quote の ±1% の額。無ければ表示の流動性（reported）", () => {
    expect(depthOf(row({ ticker: "A", poolQuote: { state: "ok", sellPerShare: 1, buyPerShare: 1, midPerShare: 1, midDeviationBps: 0, within1pct: { usd: 25_554, atLeast: false } } }))).toEqual({ usd: 25_554, atLeast: false, reported: false });
    expect(depthOf(row({ ticker: "B", reserveUsd: 18_000 }))).toEqual({ usd: 18_000, atLeast: false, reported: true });
  });
});

describe("比較できない銘柄の理由の内訳", () => {
  it("lib/band.ts の理由を 5 つの区分に分け、数える", () => {
    const rows = [
      nc("A", "thin pool (reserves under $50k)"),
      nc("B", "thin pool (reserves under $50k)"),
      nc("C", "few recent trades: the pool price may be out of date"),
      nc("D", "empty pool (onchain liquidity is under 10% of the displayed figure)", { liquidityState: "empty" }),
      nc("E", "no reference"),
      nc("F", "warming up"),
    ];
    expect(reasonOf(rows[3])).toBe("empty");
    expect(reasonCounts(rows)).toEqual([
      { id: "thin", n: 2 },
      { id: "fewTrades", n: 1 },
      { id: "empty", n: 1 },
      { id: "noRef", n: 1 },
      { id: "warming", n: 1 },
    ]);
    expect(reasonOf(nc("G", "fast market: prices are moving too quickly to compare"))).toBe("other");
  });
  it("labelOf が Not comparable の行だけが対象（判定は読むだけ）", () => {
    expect(labelOf(nc("A", "no reference"))).toBe("Not comparable");
  });
});

describe("ヘッダーの更新表示", () => {
  it("経過は秒で数え、60 秒を超えたら stale", () => {
    expect(freshness(12_000, 0)).toEqual({ sec: 12, stale: false });
    expect(freshness(60_000, 0).stale).toBe(false);
    expect(freshness(61_000, 0).stale).toBe(true);
  });
});
