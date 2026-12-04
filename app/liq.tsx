import { usd } from "@/lib/format";
import type { LiquidityState } from "@/lib/onchain";

/**
 * 流動性の表示。確かめられたとき（onchain）は確かめた値に小さな印、表示値（CoinGecko）はツールチップに残す。
 * Empty pool = 表示値の 10% 未満。unverified = 読めなかった（表示値のまま）。null = 確かめていない（$10k 未満など）
 */
export function Liq({ value, cg, state }: { value: number | null; cg: number | null; state: LiquidityState | null }) {
  const tip =
    state === "onchain"
      ? `Verified onchain from the pool's token accounts.${cg !== null ? ` CoinGecko shows ${usd(cg, 0)}.` : ""}`
      : state === "empty"
        ? `Onchain value is under 10% of the displayed figure${cg !== null ? ` (CoinGecko shows ${usd(cg, 0)})` : ""}. The pool holds almost nothing.`
        : state === "verifying"
          ? "Reading this pool's token accounts onchain. Until that finishes the figure is the displayed value, and the verdict follows the usual rules."
        : state === "unverified"
          ? "Could not read this pool's token accounts onchain; the figure is the displayed value."
          : undefined;
  return (
    <span title={tip}>
      {value === null ? "—" : usd(value, 0)}
      {state === "onchain" && <span className="mark">onchain</span>}
      {state === "empty" && <span className="badge alert">Empty pool</span>}
      {state === "unverified" && <span className="mark">unverified</span>}
      {state === "verifying" && <span className="mark">verifying…</span>}
    </span>
  );
}
