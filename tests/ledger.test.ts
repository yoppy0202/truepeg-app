import { describe, expect, it } from "vitest";
import { aggregateFlow, type FlowPool } from "@/lib/flow";
import { mintPoolCandidates, pickPool, xstocksMints } from "@/lib/universe";

const SPCX = "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8";
const ONDO = "wzAyQTorWyoVXuJKj2111111111111111111111111"; // 他の発行体のトークン（Xs で始まらない）

describe("台帳からの対象の作り方", () => {
  const detail = {
    tokens: [
      { symbol: "spcxb", issuer_details: { id: "bstocks-ecosystem" }, platforms: { "binance-smart-chain": "0xabc" } },
      { symbol: "spcxx", issuer_details: { id: "xstocks-ecosystem" }, platforms: { solana: SPCX, ethereum: "0xdef" } },
      { symbol: "spcxon", issuer_details: { id: "ondo-tokenized-assets" }, platforms: { solana: ONDO } },
    ],
  };

  it("発行体 xStocks のトークンのうち、Solana の mint が Xs で始まるものだけを取る", () => {
    expect(xstocksMints(detail)).toEqual([{ mint: SPCX, symbol: "spcxx" }]);
  });

  it("Solana の mint が無い・Xs で始まらない xStocks 発行のトークンは取らない", () => {
    expect(xstocksMints({ tokens: [{ issuer_details: { id: "xstocks-ecosystem" }, platforms: { ethereum: "0xdef" } }] })).toEqual([]);
    expect(xstocksMints({ tokens: [{ issuer_details: { id: "xstocks-ecosystem" }, platforms: { solana: ONDO } }] })).toEqual([]);
    expect(xstocksMints(null)).toEqual([]);
  });

  it("プールは、その mint を base に持つ USD 建てで残高 $10k 以上の最大を選ぶ（SPYx のように最大のプールが別名のときも見つかる）", () => {
    const items = [
      { attributes: { address: "meme", name: "STONK / SPCXx", reserve_in_usd: "9000000" }, relationships: { base_token: { data: { id: "solana_other" } } } },
      { attributes: { address: "sol", name: "SPCXx / SOL", reserve_in_usd: "3000000" }, relationships: { base_token: { data: { id: `solana_${SPCX}` } } } },
      { attributes: { address: "usdc", name: "SPCXx / USDC", reserve_in_usd: "1432000" }, relationships: { base_token: { data: { id: `solana_${SPCX}` } } } },
      { attributes: { address: "small", name: "SPCXx / USDC", reserve_in_usd: "900" }, relationships: { base_token: { data: { id: `solana_${SPCX}` } } } },
    ];
    expect(pickPool(mintPoolCandidates(SPCX, items), new Set([SPCX]))?.address).toBe("usdc");
  });
});

describe("資金の流れの並びと対象の判定", () => {
  const pool = (o: Partial<FlowPool>): FlowPool => ({
    address: "a", name: "X / Q", quoteMint: "Q", quoteSymbol: "Q", dex: "raydium", reserve: 0, vol24: 0, createdAt: null, ...o,
  });

  it("既定は「出来高 ÷ 自身の残高」の大きい順。比が出せない行は後ろ（出来高の順）", () => {
    const tickers = new Map([["BRK", "BRK.Bx"], ["SPCX", "SPCXx"], ["NOP", "NOPx"]]);
    const own = new Map([["BRK", 54_587], ["SPCX", 1_432_000]]);
    const { stocks } = aggregateFlow(
      [
        pool({ quoteMint: "SPCX", quoteSymbol: "SPCXx", vol24: 4_100_000 }), // 比 約 2.9
        pool({ quoteMint: "BRK", quoteSymbol: "BRK.Bx", vol24: 3_400_000 }), // 比 約 62
        pool({ quoteMint: "NOP", quoteSymbol: "NOPx", vol24: 9_000_000 }), // 台帳にあるが自身のプールが無い → 比なし
      ],
      tickers, own, 0,
    );
    expect(stocks.map((s) => s.symbol)).toEqual(["BRK.Bx", "SPCXx", "NOPx"]);
  });

  it("台帳の xStocks なら、自身のプールが一覧に無くても「対象外」にしない", () => {
    const { stocks } = aggregateFlow([pool({ quoteMint: "NOP", quoteSymbol: "NOPx" })], new Map([["NOP", "NOPx"]]), new Map(), 0);
    expect(stocks[0].tracked).toBe(true);
  });
});
