import { describe, expect, it } from "vitest";
import { CALENDAR_VERIFIED_THROUGH, US_HOLIDAYS, deviationBps, marketState, perShare, qualityFlags } from "@/lib/fairvalue";
import { LAST_TRADE_MAX_MIN, MIN_TRADES_H1 } from "@/lib/params";
import { effectiveMultiplier } from "@/lib/solana";
import type { Reference } from "@/lib/types";
import { NFLX, STRC } from "./fixtures";

const ref = (price: number, bandBps = 10): Reference => ({
  price, min: price, max: price, bandBps, ageSec: 300, markets: [], components: [], nFresh: 5,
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
  });

  it("倍率が取れないときは 1 株あたりも null", () => {
    expect(perShare(100, null)).toBeNull();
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
  it("約定が少ない（直近 1 時間 5 件未満）か、最後の約定が 30 分より前なら古い（Stale price）。分からなければ付けない", () => {
    expect(MIN_TRADES_H1).toBe(5);
    expect(LAST_TRADE_MAX_MIN).toBe(30);
    expect(qualityFlags(1e6, 0).old).toBe(true);
    expect(qualityFlags(1e6, 4, "5m").old).toBe(true); // MCDx・PLTRx の型
    expect(qualityFlags(1e6, 5, "5m").old).toBe(false); // 境界: 5 件は通る
    expect(qualityFlags(1e6, 7, "30m").old).toBe(false); // 30 分以内は通る
    expect(qualityFlags(1e6, 50, "1h").old).toBe(true); // 最後の約定が 30 分〜1 時間前
    expect(qualityFlags(1e6, 50, "over1h").old).toBe(true);
    expect(qualityFlags(1e6, null).old).toBe(false);
    expect(qualityFlags(1e6, 50, null).old).toBe(false);
  });
});

describe("休場日・短縮日（NYSE 公式 hours-calendars、2026-12〜2027-12）", () => {
  const closedDays = [
    "2026-12-25", "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31",
    "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
  ];
  it("公式の休場日 11 日は、取引時間の最中でも休場", () => {
    expect(US_HOLIDAYS.size).toBe(11);
    for (const d of closedDays) {
      const [y, m, day] = d.split("-").map(Number);
      expect(marketState(Date.UTC(y, m - 1, day, 16, 0)), d).toBe("closed"); // 11:00 ET 前後
      expect(marketState(Date.UTC(y, m - 1, day, 22, 0)), d).toBe("closed"); // 時間外の時刻でも休場
    }
  });
  it("休場日の前後の平日は通常どおり（2027-02-12 金・2027-02-16 火）", () => {
    expect(marketState(Date.UTC(2027, 1, 12, 16, 0))).toBe("regular");
    expect(marketState(Date.UTC(2027, 1, 16, 16, 0))).toBe("regular");
  });
  it("短縮日 3 日は 13:00 ET（18:00Z）で取引時間が終わり、17:00 ET（22:00Z）まで時間外", () => {
    for (const [y, m, d] of [[2026, 11, 27], [2026, 12, 24], [2027, 11, 26]]) {
      expect(marketState(Date.UTC(y, m - 1, d, 17, 59)), String([y, m, d])).toBe("regular");
      expect(marketState(Date.UTC(y, m - 1, d, 18, 0))).toBe("extended");
      expect(marketState(Date.UTC(y, m - 1, d, 21, 59))).toBe("extended");
      expect(marketState(Date.UTC(y, m - 1, d, 22, 0))).toBe("closed");
    }
  });
  it("通常日は 16:00 ET の後も 20:00 ET まで時間外（2026-12-23 水）", () => {
    expect(marketState(Date.UTC(2026, 11, 23, 22, 0))).toBe("extended"); // 17:00 ET
    expect(marketState(Date.UTC(2026, 11, 24, 1, 0))).toBe("closed"); // 20:00 ET
  });
  it("確認済みの期間の終わり", () => {
    expect(CALENDAR_VERIFIED_THROUGH).toBe("2027-12-31");
  });
});
