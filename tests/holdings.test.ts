import { describe, expect, it } from "vitest";
import { computeHolding, isValidAddress, sharesFromAmount, sumByMint } from "@/lib/holdings";
import { SAMPLE_ADDRESS } from "@/lib/sample";
import { effectiveMultiplier } from "@/lib/solana";
import type { Reference } from "@/lib/types";
import { STRC } from "./fixtures";

// 実データ（2026-12-03、サンプル口座 DU9dgB… の STRCx。getTokenAccountsByOwner・jsonParsed の tokenAmount そのまま）
const REAL = { amount: "169573945183", decimals: 8, uiAmount: 1881.60337624, uiAmountString: "1881.60337624" };
// 同日の mint の設定（有効時刻 1796261400 を過ぎているので newMultiplier が有効）
const M = effectiveMultiplier(STRC.multiplier, STRC.newMultiplier, STRC.effectiveAt, 1796278000);

describe("倍率の二重適用なし", () => {
  it("RPC の uiAmount はすでに倍率込み: 生の amount ÷ 10^decimals × 有効な倍率 = uiAmount", () => {
    expect(M.effective).toBeCloseTo(1.1096064163731432, 12);
    const shares = sharesFromAmount(REAL.amount, REAL.decimals, M);
    expect(shares).toBeCloseTo(REAL.uiAmount, 6);
  });

  it("uiAmount にもう一度倍率を掛けると別の値になる（これを使わない）", () => {
    const double = REAL.uiAmount * M.effective;
    expect(Math.abs(double - REAL.uiAmount)).toBeGreaterThan(100); // 約 +10.96% の差
  });

  it("生の数量（倍率なし）と株数は、倍率の分だけ違う", () => {
    const h = computeHolding({
      ticker: "STRCx", mint: STRC.mint, amountRaw: BigInt(REAL.amount), decimals: REAL.decimals,
      multiplier: M, poolPrice: 108.352, reference: null,
    });
    expect(h.rawQty).toBeCloseTo(1695.73945183, 6);
    expect(h.shares).toBeCloseTo(1881.60337624, 6);
    expect(h.shares! / h.rawQty).toBeCloseTo(M.effective, 10);
  });

  it("評価額: 補正後 = 株数 × (プール価格 ÷ 倍率) = 生の数量 × プール価格。参照では 株数 × 参照", () => {
    const ref = { price: 97.84 } as Reference;
    const h = computeHolding({
      ticker: "STRCx", mint: STRC.mint, amountRaw: BigInt(REAL.amount), decimals: REAL.decimals,
      multiplier: M, poolPrice: 108.352, reference: ref,
    });
    expect(h.valuePool).toBeCloseTo(h.rawQty * 108.352, 4);
    expect(h.valueRef).toBeCloseTo(REAL.uiAmount * 97.84, 3);
  });

  it("倍率が取れないときは株数・評価額を作らない", () => {
    const h = computeHolding({
      ticker: "X", mint: "m", amountRaw: 1n, decimals: 8, multiplier: null, poolPrice: 1, reference: null,
    });
    expect(h.shares).toBeNull();
    expect(h.valuePool).toBeNull();
    expect(h.valueRef).toBeNull();
  });
});

describe("口座の集計とアドレスの検査", () => {
  const acct = (mint: string, amount: string) => ({
    account: { data: { parsed: { info: { mint, tokenAmount: { amount, decimals: 8 } } } } },
  });

  it("対象の mint だけを合計し、ほかの mint は無視する", () => {
    const r = sumByMint(
      { value: [acct("A", "100"), acct("A", "50"), acct("B", "7"), acct("NOPE", "999")] },
      new Set(["A", "B"]),
    );
    expect(r.get("A")).toBe(150n);
    expect(r.get("B")).toBe(7n);
    expect(r.has("NOPE")).toBe(false);
  });

  it("amount が数字でない口座は無視する", () => {
    expect(sumByMint({ value: [acct("A", "1.5"), acct("A", "x")] }, new Set(["A"])).size).toBe(0);
  });

  it("アドレスの形: サンプルは有効、短い・不正な文字・長すぎるものは無効", () => {
    expect(isValidAddress(SAMPLE_ADDRESS.address)).toBe(true);
    expect(isValidAddress(STRC.mint)).toBe(true);
    expect(isValidAddress("abc")).toBe(false);
    expect(isValidAddress("0".repeat(44))).toBe(false); // 0 は base58 に無い
    expect(isValidAddress("1".repeat(33))).toBe(false); // 32 バイトに戻らない
    expect(isValidAddress("")).toBe(false);
  });
});
