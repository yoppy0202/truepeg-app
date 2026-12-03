import { describe, expect, it } from "vitest";
import { sellAmountRaw, summarizeQuote } from "@/lib/jupiter";
import { effectiveMultiplier } from "@/lib/solana";

describe("売り見積もりの計算", () => {
  it("$1,000 を売る数量 = 1000 ÷ プール価格 を最小単位に直す（decimals 8）", () => {
    expect(sellAmountRaw(1000, 151.9996, 8)).toBe(Math.round((1000 / 151.9996) * 1e8));
  });

  it("受取額・株数・1 株あたり・参照との差（NVDAx の実測: $1,000 → $1,000.36 USDC）", () => {
    const m = effectiveMultiplier(1.00282, null, 0, 0);
    const poolPrice = 151.9996;
    const q = summarizeQuote(1000, 1_000_360_000, poolPrice, 8, m, 151.23);
    // out の単位は USDC の最小単位（1e6）
    expect(q.received).toBeCloseTo(1000.36, 2);
    expect(q.shares).toBeCloseTo((1000 / poolPrice) * 1.00282, 6);
    expect(q.receivedPerShare).toBeCloseTo(q.received / q.shares, 10);
    expect(q.diffVsRefBps).toBeCloseTo((q.receivedPerShare / 151.23 - 1) * 1e4, 6);
  });

  it("参照が無いときは差を出さない", () => {
    const m = effectiveMultiplier(1, null, 0, 0);
    expect(summarizeQuote(1000, 1e9, 100, 8, m, null).diffVsRefBps).toBeNull();
  });
});
