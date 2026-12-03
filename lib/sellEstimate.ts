// 保有の売り見積もりを段階で出す。全量が取れなければ $100k → $10k → $1k の順に試し、取れた最大の額を返す。
// 取れなかったものは「取れなかった」と返す（値を作らない）。
import { sellAmountRaw, type QuoteResult } from "./jupiter";
import type { Multiplier } from "./types";

export const TIERS_USD = [100_000, 10_000, 1_000] as const;

export type SellEstimate =
  | { kind: "full"; received: number; diffVsRefBps: number | null }
  | { kind: "partial"; tierUsd: number; received: number; diffVsRefBps: number | null }
  | { kind: "none"; reason: string };

/** 受取額（USDC）の 1 株あたりと、参照価格に対する差（bps） */
export function diffVsRef(receivedUsd: number, tokensRaw: number, m: Multiplier, refPrice: number | null): number | null {
  const shares = tokensRaw * m.effective;
  if (!refPrice || refPrice <= 0 || !(shares > 0)) return null;
  return (receivedUsd / shares / refPrice - 1) * 1e4;
}

export async function estimateSell(a: {
  amountRaw: bigint;
  decimals: number;
  multiplier: Multiplier;
  poolPrice: number;
  refPrice: number | null;
  /** 保有の評価額（USD）。これ以上の段は試さない */
  valueUsd: number;
  quote: (amountRaw: number) => Promise<QuoteResult>;
}): Promise<SellEstimate> {
  const full = await a.quote(Number(a.amountRaw));
  if (full.out !== null) {
    const received = full.out / 1e6;
    return { kind: "full", received, diffVsRefBps: diffVsRef(received, Number(a.amountRaw) / 10 ** a.decimals, a.multiplier, a.refPrice) };
  }
  // 通信の失敗のときは段階を試さない（呼び出しを増やさない）。流動性不足のときだけ小さい額で試す
  if (full.reason !== "insufficient liquidity") return { kind: "none", reason: "quote unavailable" };
  for (const tier of TIERS_USD) {
    if (tier >= a.valueUsd) continue;
    const raw = sellAmountRaw(tier, a.poolPrice, a.decimals);
    const r = await a.quote(raw);
    if (r.out !== null) {
      const received = r.out / 1e6;
      return { kind: "partial", tierUsd: tier, received, diffVsRefBps: diffVsRef(received, raw / 10 ** a.decimals, a.multiplier, a.refPrice) };
    }
  }
  return { kind: "none", reason: "insufficient liquidity" };
}
