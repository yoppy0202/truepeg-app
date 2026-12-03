import { describe, expect, it } from "vitest";
import { deviationBps, marketState, perShare, qualityFlags, withinBand } from "@/lib/fairvalue";
import { effectiveMultiplier } from "@/lib/solana";
import type { Reference } from "@/lib/types";
import { NFLX, STRC } from "./fixtures";

const ref = (price: number, bandBps = 10): Reference => ({
  price, min: price, max: price, bandBps, markets: [], components: [], nFresh: 5,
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

describe("休場日と短縮日", () => {
  it("2026-12-25・2027-01-01・2027-01-18 は平日でも休場（時間外もなし）", () => {
    expect(marketState(Date.UTC(2026, 11, 25, 15, 0))).toBe("closed"); // 金 10:00 ET
    expect(marketState(Date.UTC(2026, 11, 25, 22, 0))).toBe("closed");
    expect(marketState(Date.UTC(2027, 0, 1, 15, 0))).toBe("closed");
    expect(marketState(Date.UTC(2027, 0, 18, 15, 0))).toBe("closed"); // 月
  });
  it("休場日の翌日は通常どおり", () => {
    expect(marketState(Date.UTC(2027, 0, 19, 15, 0))).toBe("regular");
    expect(marketState(Date.UTC(2026, 11, 28, 15, 0))).toBe("regular");
  });
  it("短縮日 12/24: 18:00Z（13:00 ET）で取引時間が終わる", () => {
    expect(marketState(Date.UTC(2026, 11, 24, 17, 59))).toBe("regular");
    expect(marketState(Date.UTC(2026, 11, 24, 18, 0))).toBe("extended");
    expect(marketState(Date.UTC(2026, 11, 24, 15, 0))).toBe("regular");
  });
});

describe("薄い・古いの印", () => {
  it("残高 $50k 未満は薄い（NFLXx の約 $12k）。$50k 以上は付かない", () => {
    expect(qualityFlags(11_863, 40).thin).toBe(true);
    expect(qualityFlags(49_999, 40).thin).toBe(true);
    expect(qualityFlags(50_000, 40).thin).toBe(false);
  });
  it("直近 1 時間の約定が 0 件なら古い。約定数が不明なら付けない", () => {
    expect(qualityFlags(1e6, 0).old).toBe(true);
    expect(qualityFlags(1e6, 1).old).toBe(false);
    expect(qualityFlags(1e6, null).old).toBe(false);
  });
});
