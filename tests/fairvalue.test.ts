import { describe, expect, it } from "vitest";
import { deviationBps, marketState, perShare, withinBand } from "@/lib/fairvalue";
import { effectiveMultiplier } from "@/lib/solana";
import type { Reference } from "@/lib/types";
import { NFLX, STRC } from "./fixtures";

const ref = (price: number, bandBps = 10): Reference => ({
  price, min: price, max: price, bandBps, markets: [], nFresh: 5,
});

describe("1 株あたりと乖離", () => {
  it("STRCx: プール 109.483・倍率 1.10916・参照 98.690 → 補正後 約 +2bps、補正前 約 +1,094bps", () => {
    const m = effectiveMultiplier(STRC.multiplierRounded, null, 0, 0);
    const r = ref(STRC.ref);
    const ps = perShare(STRC.poolPrice, m);
    expect(deviationBps(ps, r)).toBeCloseTo(1.8, 0);
    expect(deviationBps(STRC.poolPrice, r)).toBeCloseTo(1094, 0);
  });

  it("NFLXx: 1 株あたりが先物（$60 前後）と同じ桁、10 倍になっていない", () => {
    const m = effectiveMultiplier(NFLX.multiplier, NFLX.newMultiplier, NFLX.effectiveAt, 1796000000);
    const ps = perShare(NFLX.poolPrice, m);
    expect(ps).toBeGreaterThan(55);
    expect(ps).toBeLessThan(65);
    expect(Math.abs(deviationBps(ps, ref(NFLX.ref)) ?? 1e9)).toBeLessThan(100);
  });

  it("参照が取れないときは null（値を作らない）", () => {
    expect(deviationBps(98.7, null)).toBeNull();
    expect(withinBand(null, null)).toBeNull();
  });

  it("倍率が取れないときは 1 株あたりも null", () => {
    expect(perShare(100, null)).toBeNull();
  });

  it("誤差幅の内側なら判定不能、外側なら判定できる", () => {
    const r = ref(100, 20);
    expect(withinBand(18, r)).toBe(true);
    expect(withinBand(-20, r)).toBe(true);
    expect(withinBand(21, r)).toBe(false);
  });
});

describe("米国市場の状態", () => {
  it("取引時間 / 時間外 / 休場", () => {
    expect(marketState(Date.UTC(2026, 11, 2, 15, 0))).toBe("regular"); // 水 10:00 ET
    expect(marketState(Date.UTC(2026, 11, 2, 22, 19))).toBe("extended"); // 水 17:19 ET
    expect(marketState(Date.UTC(2026, 11, 2, 10, 0))).toBe("extended"); // 水 05:00 ET（プレマーケット）
  });
  it("週末と深夜は休場", () => {
    expect(marketState(Date.UTC(2026, 11, 5, 15, 0))).toBe("closed"); // 土
    expect(marketState(Date.UTC(2026, 11, 3, 3, 0))).toBe("closed"); // 水 22:00 ET
    expect(marketState(Date.UTC(2026, 11, 2, 7, 0))).toBe("closed"); // 水 02:00 ET
  });
});
