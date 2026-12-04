"use client";

import { useT } from "@/app/i18n";
import { usd } from "@/lib/format";
import type { LiquidityState } from "@/lib/onchain";

/**
 * 流動性の表示。確かめられたとき（onchain）は確かめた値に小さな印、表示値（CoinGecko）はツールチップに残す。
 * Empty pool = 表示値の 10% 未満。unverified = 読めなかった（表示値のまま）。null = 確かめていない（$10k 未満など）
 */
export function Liq({ value, cg, state, block = false }: { value: number | null; cg: number | null; state: LiquidityState | null; block?: boolean }) {
  const { t } = useT();
  const cgText = cg !== null ? usd(cg, 0) : "";
  const tip =
    state === "onchain"
      ? cg !== null ? t("liq.tip.onchainCg", { cg: cgText }) : t("liq.tip.onchain")
      : state === "empty"
        ? cg !== null ? t("liq.tip.emptyCg", { cg: cgText }) : t("liq.tip.empty")
        : state === "verifying"
          ? t("liq.tip.verifying")
          : state === "unverified"
            ? t("liq.tip.unverified")
            : undefined;
  const mark = state === "onchain" ? "✓ " + t("liq.onchain") : state === "unverified" ? t("liq.unverified") : state === "verifying" ? t("liq.verifying") : null;
  return (
    <span title={tip}>
      {value === null ? "—" : usd(value, 0)}
      {block ? <span className="co">{mark}{state === "empty" && <span className="badge alert" style={{ marginLeft: 0 }}>{t("flag.empty")}</span>}</span> : (
        <>
          {mark && <span className="mark">{mark}</span>}
          {state === "empty" && <span className="badge alert">{t("flag.empty")}</span>}
        </>
      )}
    </span>
  );
}
