// Jupiter の売り見積もり（出口コストの表示だけに使う）。
// 現行の Swap API: GET https://api.jup.ag/swap/v2/order（キー無しで見積もり可。キー無しは約 0.5 回/秒 → 2.2 秒あけて直列に呼ぶ）。
// 失敗したら null（呼び出し側が「見積もり不可」と出す）。値は作らない。
import { takeGlobal } from "./limits";
import type { Multiplier } from "./types";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const USDC_DECIMALS = 6;
// JUPITER_BASE_URL は、落ちているときの画面を確かめるためだけの上書き（通常は使わない）
const BASE = process.env.JUPITER_BASE_URL?.trim() || "https://api.jup.ag/swap/v2/order";
const MIN_GAP_MS = 2200;
const TTL_MS = 60_000;

/** 売る数量（mint の最小単位）。プール価格は生のトークン 1 枚（= 1 / 10^decimals 単位）あたりの USD */
export function sellAmountRaw(usd: number, poolPrice: number, decimals: number): number {
  return Math.round((usd / poolPrice) * 10 ** decimals);
}

export type SellQuote = {
  usd: number;
  /** 売る生のトークン数 */
  tokens: number;
  /** 株数 = 生のトークン数 × 有効な倍率 */
  shares: number;
  /** 受取額（USDC） */
  received: number;
  /** 1 株あたりの受取額 */
  receivedPerShare: number;
  /** 1 株あたり参照価格に対する差（bps）。参照が無ければ null */
  diffVsRefBps: number | null;
};

export function summarizeQuote(
  usd: number,
  outAmountRaw: number,
  poolPrice: number,
  decimals: number,
  m: Multiplier,
  refPrice: number | null,
): SellQuote {
  const tokens = sellAmountRaw(usd, poolPrice, decimals) / 10 ** decimals;
  const shares = tokens * m.effective;
  const received = outAmountRaw / 10 ** USDC_DECIMALS;
  const receivedPerShare = received / shares;
  return {
    usd,
    tokens,
    shares,
    received,
    receivedPerShare,
    diffVsRefBps: refPrice && refPrice > 0 ? (receivedPerShare / refPrice - 1) * 1e4 : null,
  };
}

/** 見積もりの結果。out が null のときは reason に理由（insufficient liquidity = Jupiter returns no route, unavailable = network or format error） */
export type QuoteResult = { out: number | null; reason: "insufficient liquidity" | "unavailable" | null };

const g = globalThis as unknown as { __jup?: { chain: Promise<unknown>; cache: Map<string, { at: number; r: QuoteResult }> } };
const st = (g.__jup ??= { chain: Promise.resolve(), cache: new Map() });

/** 売り見積もり（USDC の最小単位）。失敗・経路なしは null。同じ入力は 60 秒キャッシュ、呼び出しは全体で直列 */
export function quoteSellRaw(mint: string, amountRaw: number): Promise<QuoteResult> {
  return quoteRaw(mint, USDC_MINT, amountRaw);
}

/** 買い見積もり: USDC（最小単位）→ トークン。out はトークンの最小単位 */
export function quoteBuyRaw(mint: string, usdcRaw: number): Promise<QuoteResult> {
  return quoteRaw(USDC_MINT, mint, usdcRaw);
}

/** 見積もり 1 件。同じ（入力・出力・数量）は 60 秒キャッシュ、呼び出しは全体で直列（2.2 秒あけて約 0.45 回/秒 < 0.5 回/秒） */
export function quoteRaw(inputMint: string, outputMint: string, amountRaw: number): Promise<QuoteResult> {
  const key = `${inputMint}:${outputMint}:${amountRaw}`;
  const hit = st.cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.r);
  takeGlobal("jupiter"); // キャッシュに無い見積もりだけ数える。全利用者の合計が上限を超えたら Busy（busy, try again later）
  const run = async (): Promise<QuoteResult> => {
    let r: QuoteResult = { out: null, reason: "unavailable" };
    try {
      const res = await fetch(`${BASE}?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amountRaw}`, {
        headers: { accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      const j = (await res.json()) as { outAmount?: string; error?: string };
      const n = Number(j.outAmount);
      if (res.ok && Number.isFinite(n) && n > 0) r = { out: n, reason: null };
      else if (/insufficient liquidity/i.test(j.error ?? "")) r = { out: null, reason: "insufficient liquidity" };
    } catch {
      // 通信エラー・タイムアウトは unavailable のまま
    }
    st.cache.set(key, { at: Date.now(), r });
    await new Promise((done) => setTimeout(done, MIN_GAP_MS));
    return r;
  };
  const p = st.chain.then(run, run);
  st.chain = p;
  return p;
}

export type SizeQuote = {
  usd: number;
  side: "sell" | "buy";
  /** Sell: 受取額（USDC）、Buy: 支払額（USDC） */
  usdc: number;
  shares: number;
  pricePerShare: number;
  /** 参照価格に対する差（内部単位 1/100 %）。Sell は受取が低いと負、Buy は支払が高いと正。参照が無ければ null */
  costBps: number | null;
  /** 同じ差を USD で（受取・支払 − 株数 × 参照価格）。参照が無ければ null */
  costUsd: number | null;
  /** 見積もりの 1 株あたりを、採用プールの現在の 1 株あたりと比べた差（内部単位 1/100 %）。Sell は負、Buy は正の方向に動く。プール価格が無ければ null */
  impactBps: number | null;
};

const impactOf = (pricePerShare: number, poolPerShare: number | null): number | null =>
  poolPerShare !== null && poolPerShare > 0 ? (pricePerShare / poolPerShare - 1) * 1e4 : null;

/** Sell: トークン → USDC の見積もり。tokensRaw は売った最小単位の数量 */
export function summarizeSell(usd: number, tokensRaw: number, outUsdcRaw: number, decimals: number, m: Multiplier, refPrice: number | null, poolPerShare: number | null = null): SizeQuote {
  const shares = (tokensRaw / 10 ** decimals) * m.effective;
  const usdc = outUsdcRaw / 10 ** USDC_DECIMALS;
  const pricePerShare = usdc / shares;
  const ok = !!refPrice && refPrice > 0;
  return { usd, side: "sell", usdc, shares, pricePerShare, costBps: ok ? (pricePerShare / (refPrice as number) - 1) * 1e4 : null, costUsd: ok ? usdc - shares * (refPrice as number) : null, impactBps: impactOf(pricePerShare, poolPerShare) };
}

/** Buy: USDC → トークンの見積もり。outTokensRaw は受け取るトークンの最小単位 */
export function summarizeBuy(usd: number, outTokensRaw: number, decimals: number, m: Multiplier, refPrice: number | null, poolPerShare: number | null = null): SizeQuote {
  const shares = (outTokensRaw / 10 ** decimals) * m.effective;
  const pricePerShare = usd / shares;
  const ok = !!refPrice && refPrice > 0;
  return { usd, side: "buy", usdc: usd, shares, pricePerShare, costBps: ok ? (pricePerShare / (refPrice as number) - 1) * 1e4 : null, costUsd: ok ? usd - shares * (refPrice as number) : null, impactBps: impactOf(pricePerShare, poolPerShare) };
}
