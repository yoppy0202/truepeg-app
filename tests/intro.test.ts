import { describe, expect, it } from "vitest";
import { introExample, pickExample } from "@/lib/intro";
import { effectiveMultiplier } from "@/lib/solana";
import type { BoardRow, Reference } from "@/lib/types";

const ref = (price: number, bandBps = 37): Reference => ({ price, min: price, max: price, bandBps, ageSec: 300, markets: [], components: [], nFresh: 5 });

function row(ticker: string, poolPrice: number | null, mult: number, refPrice: number | null): BoardRow {
  const m = effectiveMultiplier(mult, null, 0, 0);
  const r = refPrice === null ? null : ref(refPrice);
  const ps = poolPrice === null ? null : poolPrice / mult;
  const dev = ps !== null && r ? (ps / r.price - 1) * 1e4 : null;
  return {
    ticker, mint: ticker, poolAddress: "p", poolName: `${ticker} / USDC`, poolPrice, reserveUsd: 2e5, cgReserveUsd: 2e5, liquidityState: "onchain", multiplier: m,
    perShare: ps, reference: r, deviationBps: dev, rawDeviationBps: poolPrice !== null && r ? (poolPrice / r.price - 1) * 1e4 : null,
    verdict: dev === null || !r ? "not comparable" : Math.abs(dev) <= r.bandBps ? "in band" : "outside band", why: null,
    bandBps: r ? r.bandBps : null, exchangeBps: r ? r.bandBps : null, timeBps: r ? 0 : null, refAgeSec: r ? 300 : null, poolLastTrade: "5m", secondsToChange: null,
    thinPool: false, thin: false, old: false, tradesH1: 10, unreliable: false,
  };
}

describe("一覧の先頭の説明（実測の 1 例）", () => {
  it("STRCx の値から文を作る（固定の文言ではない）", () => {
    const s = introExample([row("NVDAx", 152, 1.00282, 151.5), row("STRCx", 109.483, 1.10916, 98.69)])!;
    expect(s).toContain("STRCx");
    expect(s).toContain("Ignore it and STRCx looks 10.9% above the stock.");
    expect(s).toContain("Apply it and the gap is 0.02% (± 0.37%).");
    expect(s).not.toContain("bps");
  });

  it("値が変われば文も変わる", () => {
    const a = introExample([row("STRCx", 109.483, 1.10916, 98.69)]);
    const b = introExample([row("STRCx", 108.0, 1.10961, 97.0)]);
    expect(a).not.toBe(b);
  });

  it("STRCx が使えないときは、補正の効きが最も大きい銘柄", () => {
    const rows = [row("STRCx", null, 1.1, 98), row("NFLXx", 593.9, 10, 60.13), row("NVDAx", 152, 1.00282, 151.5)];
    expect(pickExample(rows)?.ticker).toBe("NFLXx");
  });

  it("使える銘柄が無ければ null（値を作らない）", () => {
    expect(introExample([row("STRCx", 100, 1.1, null)])).toBeNull();
    expect(introExample([])).toBeNull();
  });
});
