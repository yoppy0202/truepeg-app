import { describe, expect, it } from "vitest";
import { judge, lastTradeBucket, poolTimeGapBps, refTimeGapBps, type Changes } from "@/lib/band";
import { parsePool } from "@/lib/snapshot";
import { computeReference, type DerivativeRow } from "@/lib/reference";
import { spreadOf, type PoolRow } from "@/lib/detail";
import type { Reference } from "@/lib/types";

const ref = (price: number, bandBps = 10, ageSec = 580): Reference => ({
  price, min: price, max: price, bandBps, ageSec, markets: [], components: [], nFresh: 5,
});
const ch = (o: Partial<Changes> = {}): Changes => ({ m5: 5, m15: 30, m30: 50, h1: 80, ...o });
const base = { reference: ref(100), changes: ch(), lastTrade: "5m" as const, thin: false, old: false };

describe("時間差の分", () => {
  it("参照の古さ 580 秒・m15 の変化 +0.30% → 時間差の分は 30bps", () => {
    const p = parsePool({ price_change_percentage: { m5: "0.05", m15: "0.30", m30: "-0.5", h1: "1" } });
    expect(refTimeGapBps(580, p.changes)).toBeCloseTo(30, 6);
  });

  it("参照の古さを覆う最短の区間を使う（5 分・15 分・30 分）。30 分超は不明", () => {
    expect(refTimeGapBps(120, ch())).toBe(5);
    expect(refTimeGapBps(300, ch())).toBe(5);
    expect(refTimeGapBps(301, ch())).toBe(30);
    expect(refTimeGapBps(1000, ch())).toBe(50);
    expect(refTimeGapBps(1801, ch())).toBeNull();
  });

  it("値が取れない区間は不明（null）で、0 とは区別する", () => {
    const p = parsePool({ price_change_percentage: { m5: "0", m15: null } });
    expect(p.changes.m5).toBe(0);
    expect(p.changes.m15).toBeNull();
    expect(refTimeGapBps(580, p.changes)).toBeNull();
  });

  it("プール側の古さ: 5 分以内なら 0、それより古ければその区間の値動き、1 時間超は不明", () => {
    expect(poolTimeGapBps("5m", ch())).toBe(0);
    expect(poolTimeGapBps("15m", ch())).toBe(30);
    expect(poolTimeGapBps("30m", ch())).toBe(50);
    expect(poolTimeGapBps("1h", ch())).toBe(80);
    expect(poolTimeGapBps("over1h", ch())).toBeNull();
    expect(poolTimeGapBps(null, ch())).toBeNull();
  });

  it("transactions の m5・m15・m30・h1 から最後の約定の区間を出す", () => {
    const t = (m5: number, m15: number, m30: number, h1: number) => lastTradeBucket({ m5, m15, m30, h1 });
    expect(t(1, 1, 1, 1)).toBe("5m");
    expect(t(0, 2, 2, 2)).toBe("15m");
    expect(t(0, 0, 5, 5)).toBe("30m");
    expect(t(0, 0, 0, 49)).toBe("1h");
    expect(t(0, 0, 0, 0)).toBe("over1h");
    expect(lastTradeBucket({ m5: null, m15: 0, m30: 0, h1: 0 })).toBeNull();
  });
});

describe("誤差幅と 3 つの判定", () => {
  it("誤差幅 = max(10, 取引所間の差) + 時間差の分。古さ 580 秒・m15 +30bps なら 10 + 30 = 40", () => {
    const j = judge({ ...base, deviationBps: 35 });
    expect(j.exchangeBps).toBe(10);
    expect(j.timeBps).toBe(30);
    expect(j.bandBps).toBe(40);
    expect(j.verdict).toBe("in band"); // 35 ≤ 40（時間差を入れる前は 10 を超えて「外側」だった）
  });

  it("外側: |乖離| が誤差幅を超える", () => {
    expect(judge({ ...base, deviationBps: 41 }).verdict).toBe("outside band");
    expect(judge({ ...base, deviationBps: -41 }).verdict).toBe("outside band");
    expect(judge({ ...base, deviationBps: -40 }).verdict).toBe("in band");
  });

  it("プールの最後の約定が 5 分以内でなければ、その区間の値動きも足す", () => {
    const j = judge({ ...base, deviationBps: 0, lastTrade: "15m" });
    expect(j.timeBps).toBe(60); // 30（参照）+ 30（プール）
    expect(j.bandBps).toBe(70);
  });

  it("not comparable: 参照なし・価格なし・時間差不明・薄い・古い。理由を返し、判定しない", () => {
    expect(judge({ ...base, deviationBps: 5, reference: null })).toMatchObject({ verdict: "not comparable", why: "no reference" });
    expect(judge({ ...base, deviationBps: null }).verdict).toBe("not comparable");
    const unknown = judge({ ...base, deviationBps: 5, changes: ch({ m15: null }) });
    expect(unknown).toMatchObject({ verdict: "not comparable", why: "time gap unknown", timeBps: null, bandBps: null });
    expect(judge({ ...base, deviationBps: 5, thin: true }).verdict).toBe("not comparable");
    expect(judge({ ...base, deviationBps: 500, old: true }).verdict).toBe("not comparable");
    expect(judge({ ...base, deviationBps: 5, changes: null }).verdict).toBe("not comparable");
    expect(judge({ ...base, deviationBps: 5, reference: ref(100, 10, 2000) }).verdict).toBe("not comparable");
  });
});

describe("参照の古さ", () => {
  it("採用した 5 市場の最終約定からの秒数の中央値", () => {
    const NOW = 1_796_000_000;
    const row = (market: string, vol: number, age: number): DerivativeRow => ({ market, price: 100, volume_24h: vol, last_traded_at: NOW - age, contract_type: "perpetual" });
    const r = computeReference([row("a", 5, 563), row("b", 4, 580), row("c", 3, 587), row("d", 2, 570), row("e", 1, 575), row("f", 0.5, 10)], NOW)!;
    expect(r.ageSec).toBe(575);
  });
});

describe("プール間の差から止まっているプールを外す", () => {
  const pool = (address: string, perShare: number, reserve: number, tradesH1: number | null): PoolRow => ({
    address, name: address, dex: null, price: perShare, perShare, reserve, cgReserve: reserve, liquidityState: null, vol24: 1, tradesH1,
    counted: reserve >= 10_000 && (tradesH1 ?? 0) > 0, idle: tradesH1 === 0,
  });

  it("STRCx の例: 直近 1 時間の約定が 0 件のプール（残高 $48,757）は差に入れない → 比較できるプールが無い", () => {
    expect(spreadOf([pool("main", 97.75, 234_000, 81), pool("idle", 99.97, 48_757, 0)])).toBeNull();
  });

  it("残高 $10k 以上で約定のあるプールが 2 件以上あれば、その最大 − 最小", () => {
    const s = spreadOf([pool("a", 100, 50_000, 3), pool("b", 100.5, 20_000, 1), pool("idle", 110, 90_000, 0), pool("tiny", 90, 5_000, 9)])!;
    expect(s.n).toBe(2);
    expect(s.usd).toBeCloseTo(0.5, 6);
    expect(s.bps).toBeCloseTo(50, 6);
  });

  it("約定数が分からないプールは入れない（値を作らない）", () => {
    expect(spreadOf([pool("a", 100, 50_000, 3), pool("b", 101, 50_000, null)])).toBeNull();
  });
});
