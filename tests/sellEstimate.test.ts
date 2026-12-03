import { describe, expect, it, vi } from "vitest";
import type { QuoteResult } from "@/lib/jupiter";
import { estimateSell } from "@/lib/sellEstimate";
import { effectiveMultiplier } from "@/lib/solana";

const M = effectiveMultiplier(1.1096064163731432, null, 0, 0);
const base = {
  // 実データ（STRCx サンプル口座）: 1,674.66 トークン、プール価格 $108.35、約 $181k
  amountRaw: 167_465_935_947n,
  decimals: 8,
  multiplier: M,
  poolPrice: 108.352,
  refPrice: 97.84,
  valueUsd: 181_000,
};
const ok = (usd: number): QuoteResult => ({ out: Math.round(usd * 1e6), reason: null });
const noLiq: QuoteResult = { out: null, reason: "insufficient liquidity" };

describe("保有の売り見積もり（段階）", () => {
  it("全量が取れたら、その値（1 回しか呼ばない）", async () => {
    const quote = vi.fn(async () => ok(180_000));
    const r = await estimateSell({ ...base, quote });
    expect(r.kind).toBe("full");
    expect(quote).toHaveBeenCalledTimes(1);
    if (r.kind === "full") expect(r.received).toBe(180_000);
  });

  it("全量が流動性不足なら $100k → $10k → $1k の順に試し、取れた最大の額を返す", async () => {
    const amounts: number[] = [];
    const quote = vi.fn(async (raw: number) => {
      amounts.push(raw);
      // 全量と $100k は不可、$10k は可
      return amounts.length <= 2 ? noLiq : ok(10_020);
    });
    const r = await estimateSell({ ...base, quote });
    expect(r.kind).toBe("partial");
    if (r.kind === "partial") {
      expect(r.tierUsd).toBe(10_000);
      expect(r.received).toBeCloseTo(10_020, 6);
      // 参照比: 受取 ÷ (株数 × 参照) − 1
      const tokens = amounts[2] / 1e8;
      expect(r.diffVsRefBps).toBeCloseTo((10_020 / (tokens * M.effective) / 97.84 - 1) * 1e4, 6);
    }
    expect(amounts[0]).toBe(Number(base.amountRaw)); // 最初は全量
    expect(amounts[1]).toBe(Math.round((100_000 / 108.352) * 1e8)); // 次が $100k
  });

  it("評価額以上の段は試さない（$5k の保有は $1k だけ）", async () => {
    const quote = vi.fn(async (): Promise<QuoteResult> => noLiq);
    const r = await estimateSell({ ...base, valueUsd: 5_000, amountRaw: 4_600_000_000n, quote });
    expect(quote).toHaveBeenCalledTimes(2); // 全量 + $1k
    expect(r).toEqual({ kind: "none", reason: "insufficient liquidity" });
  });

  it("どの段も取れなければ none（値を作らない）", async () => {
    const r = await estimateSell({ ...base, quote: async () => noLiq });
    expect(r.kind).toBe("none");
  });

  it("通信の失敗のときは段階を試さない（呼び出しを増やさない）", async () => {
    const quote = vi.fn(async (): Promise<QuoteResult> => ({ out: null, reason: "unavailable" }));
    const r = await estimateSell({ ...base, quote });
    expect(quote).toHaveBeenCalledTimes(1);
    expect(r).toEqual({ kind: "none", reason: "quote unavailable" });
  });
});
