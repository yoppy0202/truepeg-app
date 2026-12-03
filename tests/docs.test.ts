import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pctAbs } from "@/lib/format";
import { EMPTY_RATIO, MIN_BAND_BPS, MIN_RESERVE_USD, ONCHAIN_TTL_MS, REF_FRESH_MIN, REF_TOP_N, THIN_RESERVE_USD, THRESHOLDS, UNRELIABLE_GAP } from "@/lib/params";

const readme = readFileSync("README.md", "utf8");
const method = readFileSync("app/method/page.tsx", "utf8");
const k = (n: number) => `$${(n / 1000).toLocaleString("en-US")}k`;
const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

describe("README のしきい値と式は params.ts と一致する", () => {
  const must: [string, string][] = [
    ["confidence の式", `max(${pctAbs(MIN_BAND_BPS)}, spread across those ${REF_TOP_N} markets)`],
    ["参照の対象", `the ${REF_TOP_N} most-traded perpetual futures that traded in the last ${REF_FRESH_MIN} minutes`],
    ["下限の理由", "Futures on different venues differ by up to about 0.2%, and futures are not the spot price."],
    ["Low liquidity", `low liquidity under ${k(THIN_RESERVE_USD)}`],
    ["Unreliable", `${Math.round(UNRELIABLE_GAP * 100)}% or more away from the reference`],
    ["Empty pool", `under ${Math.round(EMPTY_RATIO * 100)}% of the displayed figure`],
    ["onchain のキャッシュ", `cached for ${ONCHAIN_TTL_MS / 60_000} minutes`],
    ["一覧の最小流動性", `$10k+`],
    ["Liquidity OK", `| ${usd(THRESHOLDS.liquidityOk)} or more |`],
    ["Liquidity Caution", `| ${usd(THRESHOLDS.liquidityCaution)} or more |`],
    ["Next multiplier の窓", `within ${THRESHOLDS.multiplierWindowSec / 60} minutes before or after its activation time`],
    ["Next multiplier の先", `activates within ${THRESHOLDS.multiplierSoonSec / 3600} hours`],
    ["Flow", `| under ${THRESHOLDS.turnoverCaution}× | ${THRESHOLDS.turnoverCaution}× or more | ${THRESHOLDS.turnoverWarning}× or more |`],
    ["Largest size", `price impact under ${THRESHOLDS.ladderPct.toFixed(2)}%`],
  ];
  for (const [name, text] of must) it(name, () => expect(readme).toContain(text));

  it("定数の前提（値を変えたら README も直す）", () => {
    expect(MIN_RESERVE_USD).toBe(10_000);
    expect(pctAbs(MIN_BAND_BPS)).toBe("0.20%");
  });
});

describe("/method は数値を params から出す（文章に直書きしない）", () => {
  it("下限・しきい値の import と使用", () => {
    expect(method).toContain("pctAbs(MIN_BAND_BPS)");
    expect(method).toContain("THRESHOLDS.liquidityOk");
    expect(method).toContain("EMPTY_RATIO");
    expect(method).toContain("THIN_RESERVE_USD");
  });
  it("古い下限（0.10%）や、画面に直書きした下限が残っていない", () => {
    for (const f of ["app/method/page.tsx", "app/page.tsx", "app/token/[ticker]/page.tsx", "README.md"]) {
      expect(readFileSync(f, "utf8")).not.toContain("max(0.10%");
    }
  });
});
