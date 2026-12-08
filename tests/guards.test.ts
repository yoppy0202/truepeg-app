import { describe, expect, it } from "vitest";
import { isUnreliable } from "@/lib/band";
import { gapCells, labelOf, splitRows, summarize } from "@/lib/boardView";
import { ladderSizes, largestWithin } from "@/lib/checks";
import { summarizeBuy, summarizeSell } from "@/lib/jupiter";
import { introExample, pickExample } from "@/lib/intro";
import { effectiveMultiplier } from "@/lib/solana";
import { mintPoolCandidates, pickPool } from "@/lib/universe";
import type { BoardRow } from "@/lib/types";

const MINT = "XsvKCaNsxg2GN8jjUmq71qukMJr7Q1c5R2Mk9P8kcS8";
const ledger = new Set([MINT]);

const pool = (address: string, reserve: number, trades: number | null, quote = "USDC") => ({
  attributes: {
    address,
    name: `CMCSAx / ${quote}`,
    reserve_in_usd: String(reserve),
    transactions: trades === null ? undefined : { h1: { buys: trades, sells: 0 } },
  },
  relationships: { base_token: { data: { id: `solana_${MINT}` } } },
});

describe("採用プールの選び方: 直近 1 時間に約定がある USD プールの中で残高が最大", () => {
  it("残高が最大でも約定が無いプール（CMCSAx の Orca プール型）より、約定があるプールを選ぶ", () => {
    const items = [pool("empty-big", 157_014, 0, "USDT"), pool("active", 20_000, 3), pool("active-small", 12_000, 9)];
    expect(pickPool(mintPoolCandidates(MINT, items), ledger)?.address).toBe("active");
  });

  it("約定のあるプールが 1 つも無ければ、今までどおり残高が最大（Stale price のまま）", () => {
    const items = [pool("a", 50_000, 0), pool("b", 90_000, 0)];
    expect(pickPool(mintPoolCandidates(MINT, items), ledger)?.address).toBe("b");
  });

  it("約定数が分からないプール（null）は約定ありとは数えない。残高 $10k 未満は対象外", () => {
    const items = [pool("unknown", 80_000, null), pool("tiny-active", 9_000, 50)];
    expect(pickPool(mintPoolCandidates(MINT, items), ledger)?.address).toBe("unknown");
    expect(pickPool(mintPoolCandidates(MINT, [pool("tiny-active", 9_000, 50)]), ledger)).toBeNull();
  });
});

const m1 = effectiveMultiplier(1, null, 0, 0);
function row(ticker: string, o: Partial<BoardRow> = {}): BoardRow {
  return {
    ticker, mint: ticker, poolAddress: "p", poolName: `${ticker} / USDC`, poolPrice: 100, reserveUsd: 2e5, cgReserveUsd: 2e5, liquidityState: "onchain", multiplier: m1,
    perShare: 100, reference: { price: 100, min: 100, max: 100, bandBps: 30, ageSec: 300, markets: [], components: [], nFresh: 5 },
    deviationBps: 5, rawDeviationBps: 5, verdict: "in band", why: null,
    bandBps: 30, exchangeBps: 30, timeBps: 0, refAgeSec: 300, poolLastTrade: "5m", secondsToChange: null,
    thinPool: false, thin: false, old: false, tradesH1: 10, unreliable: false, ...o,
  };
}

describe("Not comparable の行は % を出さない", () => {
  const broken = row("CMCSAx", { verdict: "not comparable", deviationBps: 16_196_837, rawDeviationBps: 17_806_718, old: true, unreliable: true });
  it("Premium / Discount と Without multiplier は —", () => {
    expect(labelOf(broken)).toBe("Not comparable");
    expect(gapCells(broken)).toEqual({ premium: "—", without: "—" });
    expect(JSON.stringify(gapCells(broken))).not.toMatch(/%/);
  });
  it("比較できる行は % で出す（符号つき）", () => {
    expect(gapCells(row("A", { deviationBps: 83, rawDeviationBps: 1189, verdict: "outside band" }))).toEqual({ premium: "+0.83%", without: "+11.89%" });
    expect(gapCells(row("B", { deviationBps: -29, rawDeviationBps: -1, verdict: "outside band" })).premium).toBe("−0.29%");
  });
  it("2 段に分ける（上: 比較できる、下: Not comparable）と、要約の数", () => {
    const rows = [
      row("A", { verdict: "outside band", deviationBps: 40 }),
      row("B", { verdict: "outside band", deviationBps: -40 }),
      row("C"),
      row("D", { verdict: "not comparable" }),
      row("E", { verdict: "not comparable", deviationBps: null }),
    ];
    const s = splitRows(rows);
    expect(s.comparable.map((r) => r.ticker)).toEqual(["A", "B", "C"]);
    expect(s.notComparable.map((r) => r.ticker)).toEqual(["D", "E"]);
    expect(summarize(rows)).toEqual({ total: 5, premium: 1, discount: 1, watching: 0, inLine: 1, differ: 0, notComparable: 2 });
  });
});

describe("Unreliable pool price: 参照と 20% 以上離れている", () => {
  it("境界", () => {
    expect(isUnreliable(119.9, 100)).toBe(false);
    expect(isUnreliable(120, 100)).toBe(true);
    expect(isUnreliable(80, 100)).toBe(true);
    expect(isUnreliable(80.1, 100)).toBe(false);
    expect(isUnreliable(null, 100)).toBe(false);
    expect(isUnreliable(100, null)).toBe(false);
  });
});

describe("Price impact の計算と符号", () => {
  const m = effectiveMultiplier(1.1, null, 0, 0);
  it("Sell: 1 株あたりの受取がプール価格より低いと負。参照との差（vs reference price）とは別の値", () => {
    // 10 トークン = 11 株。プールは 1 株 $100。受取 $1,090 → 1 株 $99.0909 → impact −0.91%
    const q = summarizeSell(1100, 10_000_000, 1_090_000_000, 6, m, 98, 100);
    expect(q.impactBps!).toBeCloseTo((1090 / 11 / 100 - 1) * 1e4, 6);
    expect(q.impactBps!).toBeLessThan(0);
    // 参照価格 $98 に対しては有利（正）: 2 つの列は別の意味
    expect(q.costBps!).toBeGreaterThan(0);
  });
  it("Buy: 支払う 1 株あたりがプール価格より高いと正", () => {
    // 1,100 USDC で 10 トークン = 11 株 → 1 株 $100。プールが $99 なら impact +1.01%
    const q = summarizeBuy(1100, 10_000_000, 6, m, 100, 99);
    expect(q.impactBps!).toBeCloseTo((100 / 99 - 1) * 1e4, 6);
    expect(q.impactBps!).toBeGreaterThan(0);
  });
  it("プール価格が無ければ null（参照との差は別に出る）", () => {
    expect(summarizeSell(1000, 10_000_000, 1_000_000_000, 6, m, 90, null).impactBps).toBeNull();
    expect(summarizeBuy(1000, 9_000_000, 6, m, 100, 0).impactBps).toBeNull();
  });
});

describe("Largest size with price impact under 0.30%", () => {
  const rows = (c: (number | null)[]) => ladderSizes(5_000).map((r, i) => ({ ...r, impactBps: c[i] }));
  it("参照との差ではなく Price impact で判定する（参照から大きく離れていても、額による不利が小さければ満たす）", () => {
    // impact だけを見る。vs reference price が −2% でも、ここには入らない
    expect(largestWithin(rows([-5, -20, -30, -31]), "sell")).toBe(10_000);
  });
  it("Sell は負の側、Buy は正の側が不利。有利な側は常に満たす", () => {
    expect(largestWithin(rows([5, 10, 30, 31]), "buy")).toBe(10_000);
    expect(largestWithin(rows([5, 10, 30, 31]), "sell")).toBe(100_000);
  });
  it("見積もりが無い額は数えない。全て満たさなければ null", () => {
    expect(largestWithin(rows([null, null, null, null]), "sell")).toBeNull();
    expect(largestWithin(rows([-31, -40, -50, -60]), "sell")).toBeNull();
  });
});

describe("一覧の先頭の例: 倍率 1.05 以上で In line の銘柄を優先", () => {
  const big = (t: string, mult: number, o: Partial<BoardRow> = {}) =>
    row(t, { multiplier: effectiveMultiplier(mult, null, 0, 0), perShare: 100, deviationBps: 2, rawDeviationBps: (mult - 1) * 1e4, ...o });
  it("STRCx が Premium でも、倍率が大きく In line の銘柄があればそれを使う", () => {
    const rows = [big("STRCx", 1.1096, { verdict: "outside band", deviationBps: 83 }), big("ZZZx", 1.08)];
    expect(pickExample(rows)?.ticker).toBe("ZZZx");
  });
  it("倍率が 1.05 未満の In line しか無ければ今のとおり STRCx。confidence を添える", () => {
    const rows = [big("STRCx", 1.1096, { verdict: "outside band", deviationBps: 83, bandBps: 25 }), big("KOx", 1.02)];
    expect(pickExample(rows)?.ticker).toBe("STRCx");
    expect(introExample(rows)).toContain("Apply it and the gap is 0.83% (± 0.25%).");
  });
});
