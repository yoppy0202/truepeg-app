import { describe, expect, it } from "vitest";
import { effectiveMultiplier, parseMultiplier } from "@/lib/solana";
import { NFLX, STRC, mintAccount } from "./fixtures";

describe("有効な倍率", () => {
  it("NFLXx: multiplier=1.0・newMultiplier=10.0・有効時刻が過去 → 10.0", () => {
    const m = parseMultiplier(mintAccount(NFLX), 1796000000);
    expect(m?.effective).toBe(10.0);
    expect(m?.pending).toBe(false);
  });

  it("STRCx: 有効時刻が未来の時点では multiplier、予定あり", () => {
    const m = parseMultiplier(mintAccount(STRC), STRC.effectiveAt - 3 * 3600);
    expect(m?.effective).toBeCloseTo(1.10916, 5);
    expect(m?.pending).toBe(true);
    expect(m?.next).toBeCloseTo(1.10961, 5);
  });

  it("STRCx: 有効時刻を過ぎたら newMultiplier、予定なし", () => {
    const m = parseMultiplier(mintAccount(STRC), STRC.effectiveAt + 1);
    expect(m?.effective).toBeCloseTo(1.10961, 5);
    expect(m?.pending).toBe(false);
  });

  it("有効時刻ちょうどは newMultiplier（過ぎた扱い）", () => {
    expect(effectiveMultiplier(1, 2, 100, 100).effective).toBe(2);
  });

  it("値が同じなら有効時刻が未来でも予定ありにしない", () => {
    expect(effectiveMultiplier(1.5, 1.5, 200, 100).pending).toBe(false);
  });

  it("newMultiplier が無い・有効時刻 0 なら multiplier のまま", () => {
    const m = effectiveMultiplier(1.2, null, 0, 100);
    expect(m.effective).toBe(1.2);
    expect(m.pending).toBe(false);
  });

  it("scaledUiAmountConfig が無い mint は null（値を作らない）", () => {
    expect(parseMultiplier({ data: { parsed: { info: { extensions: [] } } } }, 0)).toBeNull();
    expect(parseMultiplier(null, 0)).toBeNull();
  });
});
