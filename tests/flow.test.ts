import { describe, expect, it } from "vitest";
import { aggregateFlow, newestPools, parseFlowPools, type FlowPool } from "@/lib/flow";
import { agoText } from "@/lib/format";

const NOW = 1_796_300_000;
const pool = (o: Partial<FlowPool>): FlowPool => ({
  address: "a", name: "X / BRK.Bx", quoteMint: "BRK", quoteSymbol: "BRK.Bx", dex: "raydium",
  reserve: 0, vol24: 0, createdAt: NOW - 100_000, ...o,
});

describe("資金の流れの集計", () => {
  const tickers = new Map([["BRK", "BRK.Bx"], ["SPY", "SPYx"]]);
  const own = new Map([["BRK", 54_587]]);

  it("株トークンごとにプール数・残高・出来高を合計し、出来高 ÷ 自身の残高を出す", () => {
    const { stocks } = aggregateFlow(
      [pool({ reserve: 124_545, vol24: 8_561_633 }), pool({ reserve: 19_065, vol24: 6_049_555 }), pool({ quoteMint: "SPY", quoteSymbol: "SPYx", reserve: 1_000_000, vol24: 100 })],
      tickers, own, NOW,
    );
    const brk = stocks.find((s) => s.symbol === "BRK.Bx")!;
    expect(brk.pools).toBe(2);
    expect(brk.reserve).toBe(143_610);
    expect(brk.vol24).toBe(14_611_188);
    expect(brk.ratio).toBeCloseTo(14_611_188 / 54_587, 6);
    expect(stocks[0].symbol).toBe("BRK.Bx"); // 出来高順
  });

  it("自身の残高が分からない・対象外の株トークンは比を出さない（値を作らない）", () => {
    const { stocks } = aggregateFlow(
      [pool({ quoteMint: "SPY", quoteSymbol: "SPYx", vol24: 5 }), pool({ quoteMint: "FAKE", quoteSymbol: "NVDAx", vol24: 9 })],
      tickers, own, NOW,
    );
    expect(stocks.find((s) => s.symbol === "SPYx")!.ratio).toBeNull();
    const fake = stocks.find((s) => s.symbol === "NVDAx")!;
    expect(fake.tracked).toBe(false);
    expect(fake.ratio).toBeNull();
  });

  it("新しい順に上から limit 件。作成日時の無いもの・未来のものは入れない", () => {
    const { newest } = newestPools(
      [pool({ address: "old", createdAt: NOW - 90_000 }), pool({ address: "new", createdAt: NOW - 600 }), pool({ address: "mid", createdAt: NOW - 3600 }), pool({ address: "none", createdAt: null }), pool({ address: "future", createdAt: NOW + 500 })],
      tickers, NOW, 2,
    );
    expect(newest.map((p) => p.address)).toEqual(["new", "mid"]);
  });

  it("件数: 24 時間・7 日。範囲の一番古いものが期間内なら at least", () => {
    const day = 86400;
    const ps = [pool({ address: "a", createdAt: NOW - 100 }), pool({ address: "b", createdAt: NOW - 2 * day }), pool({ address: "c", createdAt: NOW - 10 * day })];
    expect(newestPools(ps, tickers, NOW).counts).toEqual({ h24: 1, d7: 2, atLeast24: false, atLeast7: false, scanned: 3, oldestAgeSec: 10 * 86400 });
    expect(newestPools(ps.slice(0, 2), tickers, NOW).counts).toEqual({ h24: 1, d7: 2, atLeast24: false, atLeast7: true, scanned: 2, oldestAgeSec: 2 * 86400 });
    expect(newestPools([ps[0]], tickers, NOW).counts).toEqual({ h24: 1, d7: 1, atLeast24: true, atLeast7: true, scanned: 1, oldestAgeSec: 100 });
    expect(newestPools([], tickers, NOW).counts).toEqual({ h24: 0, d7: 0, atLeast24: false, atLeast7: false, scanned: 0, oldestAgeSec: null });
  });

  it("建値の株式トークン: 台帳にあれば ticker、無ければ名前のまま tracked=false", () => {
    const { newest } = newestPools([pool({ address: "a" }), pool({ address: "b", quoteMint: "FAKE", quoteSymbol: "NVDAx", createdAt: NOW - 5 })], tickers, NOW);
    expect(newest.find((p) => p.address === "a")).toMatchObject({ quotedIn: "BRK.Bx", tracked: true });
    expect(newest.find((p) => p.address === "b")).toMatchObject({ quotedIn: "NVDAx", tracked: false });
  });

  it("ago の表示: 分・時間・日", () => {
    expect(agoText(NOW - 5 * 60, NOW)).toBe("5m ago");
    expect(agoText(NOW - 3 * 3600, NOW)).toBe("3h ago");
    expect(agoText(NOW - 47 * 3600, NOW)).toBe("47h ago");
    expect(agoText(NOW - 2 * 86400, NOW)).toBe("2d ago");
    expect(agoText(null, NOW)).toBe("—");
  });

  it("megafilter の応答を読む（quote_token の mint・DEX・作成時刻）", () => {
    const [p] = parseFlowPools([
      {
        attributes: { address: "P", name: "Warren / BRK.Bx", reserve_in_usd: "124545.06", volume_usd: { h24: "8561633.8" }, pool_created_at: "2026-12-01T23:17:45Z" },
        relationships: { quote_token: { data: { id: "solana_BRKmint" } }, dex: { data: { id: "raydium" } } },
      },
    ]);
    expect(p.quoteMint).toBe("BRKmint");
    expect(p.quoteSymbol).toBe("BRK.Bx");
    expect(p.dex).toBe("raydium");
    expect(p.createdAt).toBe(Date.UTC(2026, 11, 1, 23, 17, 45) / 1000);
  });
});
