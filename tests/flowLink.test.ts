import { afterEach, describe, expect, it, vi } from "vitest";
import { aggregateFlow, type FlowPool } from "@/lib/flow";

const NOW = 1_796_300_000;
const pool = (o: Partial<FlowPool>): FlowPool => ({
  address: "a", name: "X / Y", quoteMint: "BRK", quoteSymbol: "BRK.Bx", dex: "raydium",
  reserve: 1, vol24: 1, createdAt: NOW - 100_000, ...o,
});

vi.mock("@/lib/universe", () => ({
  loadUniverse: async () => ({ entries: [{ ticker: "BRK.Bx" }, { ticker: "NVDAx" }], skipped: [], ledger: [], stale: false }),
}));

describe("ticker の形の検査（「.」を通す）", () => {
  afterEach(() => vi.resetModules());
  it("BRK.Bx は knownTicker を通り、一覧の表記を返す（大文字小文字は区別しない）", async () => {
    const { knownTicker } = await import("@/lib/guard");
    expect(await knownTicker("BRK.Bx")).toBe("BRK.Bx");
    expect(await knownTicker("brk.bx")).toBe("BRK.Bx");
    expect(await knownTicker("NVDAx")).toBe("NVDAx");
  });
  it("形が外れるもの・一覧に無いものは通さない", async () => {
    const { knownTicker, TICKER_RE } = await import("@/lib/guard");
    for (const bad of [".BRK", "BRK.", "A..B/../x", "a b", "", "A".repeat(13), "<script>", "BRK.Bx%2F"]) expect(TICKER_RE.test(bad)).toBe(false);
    expect(await knownTicker("ZZZ.x")).toBeNull();
  });
});

describe("Flow のリンクと Board の対象の一致", () => {
  const tickers = new Map([["BRK", "BRK.Bx"], ["THIN", "THINx"], ["SPY", "SPYx"]]);
  const board = { mints: new Set(["BRK"]), reasons: new Map([["THIN", "largest USD pool has under $10k liquidity"]]) };
  const { stocks } = aggregateFlow(
    [pool({}), pool({ quoteMint: "THIN", quoteSymbol: "THINx" }), pool({ quoteMint: "SPY", quoteSymbol: "SPYx" }), pool({ quoteMint: "FAKE", quoteSymbol: "NVDAx" })],
    tickers, new Map(), NOW, board,
  );
  it("リンクを付ける（listed）のは Board の対象だけ", () => {
    expect(stocks.filter((s) => s.listed).map((s) => s.symbol)).toEqual(["BRK.Bx"]);
  });
  it("台帳にあるが対象外のものは理由を持つ。理由が分からなければ汎用の文言", () => {
    expect(stocks.find((s) => s.symbol === "THINx")).toMatchObject({ tracked: true, listed: false, unlistedReason: "largest USD pool has under $10k liquidity" });
    expect(stocks.find((s) => s.symbol === "SPYx")?.unlistedReason).toBe("not on the Board");
  });
  it("台帳に無いものは tracked も listed も偽", () => {
    expect(stocks.find((s) => s.symbol === "NVDAx")).toMatchObject({ tracked: false, listed: false, unlistedReason: null });
  });
});
