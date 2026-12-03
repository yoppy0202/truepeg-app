import { describe, expect, it } from "vitest";
import { MIN_BAND_BPS } from "@/lib/params";
import { computeReference, type DerivativeRow } from "@/lib/reference";

const NOW = 1_796_000_000;
const row = (market: string, price: number, vol: number, ageSec = 60, type = "perpetual"): DerivativeRow => ({
  market, price, volume_24h: vol, last_traded_at: NOW - ageSec, contract_type: type,
});

describe("参照価格", () => {
  it("出来高上位 5 市場の中央値と最小・最大（STRCx の値）", () => {
    const rows = [
      row("CoinW", 98.48, 90), row("Binance", 98.69, 100), row("LBank", 98.70, 80),
      row("Lighter", 98.73, 70), row("Deepcoin", 98.60, 60),
      row("Small", 120, 1), // 6 番目は出来高が小さく対象外
    ];
    const r = computeReference(rows, NOW)!;
    expect(r.price).toBeCloseTo(98.69, 2);
    expect(r.min).toBe(98.48);
    expect(r.max).toBe(98.73);
    expect(r.markets).toHaveLength(5);
    expect(r.bandBps).toBeCloseTo((1 - 98.48 / 98.69) * 1e4, 0); // 約 21bps
  });

  it("誤差幅の下限は params の MIN_BAND_BPS（0.20%）", () => {
    const rows = [row("A", 60.22, 5), row("B", 60.23, 4), row("C", 60.23, 3)];
    expect(computeReference(rows, NOW)!.bandBps).toBe(MIN_BAND_BPS);
    expect(MIN_BAND_BPS).toBe(20);
  });

  it("15 分より古い約定・無期限以外は使わない", () => {
    const rows = [row("old", 50, 999, 901), row("dated", 70, 999, 10, "futures"), row("ok", 60, 1)];
    const r = computeReference(rows, NOW)!;
    expect(r.price).toBe(60);
    expect(r.nFresh).toBe(1);
  });

  it("参照が取れないときは null（値を作らない）", () => {
    expect(computeReference([], NOW)).toBeNull();
    expect(computeReference([row("old", 50, 1, 5000)], NOW)).toBeNull();
    expect(computeReference([{ contract_type: "perpetual", price: null, last_traded_at: NOW }], NOW)).toBeNull();
  });
});
