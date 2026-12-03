import { describe, expect, it } from "vitest";
import { judge } from "@/lib/band";
import { classifyLiquidity, parseBalances, valueOnchain, type TokenBalance } from "@/lib/onchain";
import { EMPTY_RATIO, MIN_BAND_BPS } from "@/lib/params";
import type { Reference } from "@/lib/types";

const X = "XsvKCaNsxg2GN8jjUmq71qukMJr7Q1c5R2Mk9P8kcS8";
const USDT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SOL = "So11111111111111111111111111111111111111112";

describe("チェーン上の評価額 = xStock 側 × プール価格 + 相手側", () => {
  it("CMCSAx の実測（Orca、表示 $157,014・ボールト CMCSAx 0.00000353 + USDT 0.06125）は約 $0.06", () => {
    const b: TokenBalance[] = [{ mint: X, amount: 0.00000353 }, { mint: USDT, amount: 0.06125 }];
    const v = valueOnchain(b, X, 45_040.66)!;
    expect(v.usd).toBeCloseTo(0.00000353 * 45_040.66 + 0.06125, 6);
    expect(v.usd).toBeLessThan(0.25);
  });

  it("倍率は掛けない（プール価格は生のトークン 1 枚の価格）", () => {
    const v = valueOnchain([{ mint: X, amount: 100 }, { mint: USDC, amount: 1000 }], X, 50)!;
    expect(v.xUsd).toBe(5000);
    expect(v.quoteUsd).toBe(1000);
    expect(v.usd).toBe(6000);
  });

  it("報酬トークンなど無関係な口座は数えない（ステーブルと xStock だけ）", () => {
    const v = valueOnchain([{ mint: X, amount: 10 }, { mint: USDC, amount: 100 }, { mint: "RewardMint", amount: 1e9 }], X, 10)!;
    expect(v.usd).toBe(200);
  });

  it("SOL 建てなどは、quote の mint と USD 価格が分かれば評価する。価格が無ければ null", () => {
    const b = [{ mint: X, amount: 2 }, { mint: SOL, amount: 10 }];
    expect(valueOnchain(b, X, 100, { mint: SOL, priceUsd: 150 })!.usd).toBe(200 + 1500);
    expect(valueOnchain(b, X, 100, { mint: SOL, priceUsd: null })).toBeNull();
    expect(valueOnchain(b, X, 100)).toBeNull(); // 相手側がステーブルではない
  });

  it("読めないとき（口座なし・価格なし・相手側の口座なし）は null = unverified。値を作らない", () => {
    expect(valueOnchain([], X, 100)).toBeNull();
    expect(valueOnchain([{ mint: X, amount: 1 }, { mint: USDC, amount: 1 }], X, null)).toBeNull();
    expect(valueOnchain([{ mint: X, amount: 5 }], X, 100)).toBeNull();
  });
});

describe("Empty pool の判定（表示値の 10% 未満）", () => {
  it("表示 $157,014・チェーン上 $0.06 → Empty pool（チェーン上の値を使う）", () => {
    expect(classifyLiquidity(157_014, 0.06)).toEqual({ state: "empty", usd: 0.06 });
  });
  it("境界: 表示値のちょうど 10% は Empty ではない。未満は Empty", () => {
    expect(EMPTY_RATIO).toBe(0.1);
    expect(classifyLiquidity(100_000, 10_000).state).toBe("onchain");
    expect(classifyLiquidity(100_000, 9_999.99).state).toBe("empty");
  });
  it("確かめられたらチェーン上の値。大きくても小さめでも onchain", () => {
    expect(classifyLiquidity(233_538, 252_000)).toEqual({ state: "onchain", usd: 252_000 });
  });
  it("読めなかったら unverified: 表示値のまま（値を作らない）", () => {
    expect(classifyLiquidity(11_426, null)).toEqual({ state: "unverified", usd: 11_426 });
    expect(classifyLiquidity(null, null)).toEqual({ state: "unverified", usd: null });
  });
});

describe("RPC の応答の読み取り", () => {
  const acc = (mint: string, amount: string, decimals: number, ui: number) => ({ account: { data: { parsed: { info: { mint, tokenAmount: { amount, decimals, uiAmount: ui, uiAmountString: String(ui) } } } } } });
  it("生の数量（amount ÷ 10^decimals）を取る。壊れた行は飛ばす", () => {
    const r = { value: [acc(USDT, "61250", 6, 0.06125), { account: { data: {} } }] };
    expect(parseBalances(r)).toEqual([{ mint: USDT, amount: 0.06125 }]);
    expect(parseBalances(null)).toEqual([]);
  });
  it("倍率つきトークン（NFLXx 型）: uiAmount は倍率込みだが、生の数量を使うので倍率が二重にならない", () => {
    // 生 177.88 トークン × 倍率 10 = uiAmount 1778.8。プール価格は生 1 枚あたり $593.4 → 評価額は 177.88 × 593.4（1778.8 × 593.4 ではない）
    const bal = parseBalances({ value: [acc(X, "17788000000", 8, 1778.8), acc(USDC, "1295229371", 6, 1295.229371)] });
    expect(bal[0].amount).toBeCloseTo(177.88, 6);
    const v = valueOnchain(bal, X, 593.4)!;
    expect(v.xUsd).toBeCloseTo(177.88 * 593.4, 4);
    expect(v.usd).toBeLessThan(110_000);
  });
});

describe("Empty pool は Not comparable（Stale price より優先して理由に出す）", () => {
  const ref: Reference = { price: 100, min: 100, max: 100, bandBps: MIN_BAND_BPS, ageSec: 300, markets: [], components: [], nFresh: 5 };
  const base = { deviationBps: 5, reference: ref, changes: { m5: 0, m15: 0, m30: 0, h1: 0 }, lastTrade: "5m" as const, thin: true, old: true };
  it("empty と stale が同時でも、理由は empty pool", () => {
    const j = judge({ ...base, empty: true });
    expect(j.verdict).toBe("not comparable");
    expect(j.why).toMatch(/^empty pool/);
    expect(judge({ ...base, empty: false }).why).toMatch(/^thin pool/);
  });
});

describe("confidence の下限", () => {
  it("下限は 0.20%（20）。定数は 1 か所", () => {
    expect(MIN_BAND_BPS).toBe(20);
  });
  it("META −0.11%・MCDx +0.12% の型（下限 0.10% だと外れ、0.20% なら In line）", () => {
    const mk = (band: number): Reference => ({ price: 100, min: 100, max: 100, bandBps: band, ageSec: 0, markets: [], components: [], nFresh: 5 });
    const i = { reference: mk(MIN_BAND_BPS), changes: { m5: 0, m15: 0, m30: 0, h1: 0 }, lastTrade: "5m" as const, thin: false, old: false };
    expect(judge({ ...i, deviationBps: -11 }).verdict).toBe("in band");
    expect(judge({ ...i, deviationBps: 12 }).verdict).toBe("in band");
    expect(judge({ ...i, deviationBps: 21 }).verdict).toBe("outside band");
    expect(judge({ ...i, reference: mk(10), deviationBps: -11 }).verdict).toBe("outside band");
  });
});
