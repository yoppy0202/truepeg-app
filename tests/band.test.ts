import { describe, expect, it } from "vitest";
import { WHY_FAST, WHY_WARMING, judge, lastTradeBucket } from "@/lib/band";
import { computeReference, type DerivativeRow } from "@/lib/reference";
import { spreadOf, type PoolRow } from "@/lib/detail";
import type { Reference } from "@/lib/types";

const ref = (price: number, bandBps = 20, ageSec = 580): Reference => ({
  price, min: price, max: price, bandBps, ageSec, markets: [], components: [], nFresh: 5,
});
// 同じ時刻の比較（指示 27）: 差と、参照の時刻の前後でプール価格が動いた幅
const same = (deviationBps: number, spreadBps = 30) => ({ deviationBps, spreadBps });
const base = { reference: ref(100), deviationBps: 0, sameTime: same(0), thin: false, old: false };

describe("最後の約定の区間", () => {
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

describe("信頼幅と判定（指示 27: 同じ時刻の差で決める）", () => {
  it("信頼幅 = 取引所間の差 + 参照の時刻の前後でプール価格が動いた幅。20 + 30 = 50", () => {
    const j = judge({ ...base, sameTime: same(35) });
    expect(j.exchangeBps).toBe(20);
    expect(j.timeBps).toBe(30);
    expect(j.bandBps).toBe(50);
    expect(j.verdict).toBe("in band");
  });

  it("外側: 同じ時刻の差の絶対値が信頼幅を超える。ちょうどは範囲内", () => {
    expect(judge({ ...base, sameTime: same(51) }).verdict).toBe("outside band");
    expect(judge({ ...base, sameTime: same(-51) }).verdict).toBe("outside band");
    expect(judge({ ...base, sameTime: same(-50) }).verdict).toBe("in band");
  });

  it("判定に使うのは同じ時刻の差。いまのプール価格が離れていても、同じ時刻には離れていなければ In line（プールが参照と一緒に動いた）", () => {
    expect(judge({ ...base, deviationBps: 350, sameTime: same(10) }).verdict).toBe("in band");
    // 逆に、いまは重なっていても、同じ時刻に離れていれば外側
    expect(judge({ ...base, deviationBps: 5, sameTime: same(200) }).verdict).toBe("outside band");
  });

  it("履歴が足りない（sameTime = null）→ Not comparable（warming up）。いまの価格で代わりに判定しない", () => {
    const j = judge({ ...base, deviationBps: 350, sameTime: null });
    expect(j).toMatchObject({ verdict: "not comparable", why: WHY_WARMING });
  });

  it("信頼幅が 3% を超えたら Not comparable（fast market）。3% ちょうどは判定する", () => {
    expect(judge({ ...base, sameTime: same(10, 281) })).toMatchObject({ verdict: "not comparable", why: WHY_FAST });
    expect(judge({ ...base, sameTime: same(10, 280) }).verdict).toBe("in band"); // 20 + 280 = 300
  });

  it("not comparable: 参照なし・価格なし・薄い・古い。理由を返し、判定しない", () => {
    expect(judge({ ...base, reference: null })).toMatchObject({ verdict: "not comparable", why: "no reference" });
    expect(judge({ ...base, deviationBps: null }).verdict).toBe("not comparable");
    expect(judge({ ...base, thin: true }).verdict).toBe("not comparable");
    expect(judge({ ...base, sameTime: same(500), old: true }).verdict).toBe("not comparable");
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
