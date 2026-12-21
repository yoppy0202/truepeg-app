import { describe, expect, it } from "vitest";
import { verdictLabel } from "@/lib/band";
import {
  THRESHOLDS, adverseBps, attentionCount, flowCheck, freshnessCheck, ladderSizes, largestWithin, liquidityCheck, marketCheck, multiplierCheck,
} from "@/lib/checks";
import { marketInfo } from "@/lib/fairvalue";
import { durationLabel, pct, pctAbs, pctRange } from "@/lib/format";
import { GLOSSARY, tip } from "@/lib/glossary";
import { summarizeBuy, summarizeSell } from "@/lib/jupiter";
import { effectiveMultiplier } from "@/lib/solana";

describe("% の書式（内部の単位は 1/100 %）", () => {
  it("小数 2 桁・符号つき・マイナスは U+2212", () => {
    expect(pct(35)).toBe("+0.35%");
    expect(pct(-3)).toBe("−0.03%");
    expect(pct(1094)).toBe("+10.94%");
    expect(pct(-12345)).toBe("−123.45%");
  });
  it("丸めて 0 になるときは符号を付けない。値が無ければ —", () => {
    expect(pct(0)).toBe("0.00%");
    expect(pct(0.4)).toBe("0.00%");
    expect(pct(null)).toBe("—");
    expect(pct(Number.NaN)).toBe("—");
  });
  it("符号なしと誤差幅（± 0.13%）", () => {
    expect(pctAbs(-13)).toBe("0.13%");
    expect(pctRange(13.3)).toBe("± 0.13%");
    expect(pctRange(null)).toBe("± ?");
  });
  it("画面の文言に bps を出さない", () => {
    expect(pct(35)).not.toMatch(/bps/i);
    expect(pctRange(35)).not.toMatch(/bps/i);
  });
  it("残り時間の表記", () => {
    expect(durationLabel(463)).toBe("7h 43m");
    expect(durationLabel(12)).toBe("12m");
    expect(durationLabel(3000)).toBe("2d 2h");
  });
});

describe("判定の 4 つの文言", () => {
  it("In line / Premium / Discount / Not comparable。Premium・Discount は外側のときだけ", () => {
    expect(verdictLabel("in band", 5)).toBe("In line");
    expect(verdictLabel("in band", -5)).toBe("In line");
    expect(verdictLabel("outside band", 28)).toBe("Premium");
    expect(verdictLabel("outside band", -112)).toBe("Discount");
    expect(verdictLabel("not comparable", 50)).toBe("Not comparable");
    expect(verdictLabel("outside band", null)).toBe("Not comparable");
  });
});

describe("Checks の 5 項目のしきい値（境界値）", () => {
  it("Liquidity: 500,000 以上 OK、50,000 以上 Caution、未満 Warning", () => {
    expect(liquidityCheck(500_000).level).toBe("OK");
    expect(liquidityCheck(499_999.99).level).toBe("Caution");
    expect(liquidityCheck(50_000).level).toBe("Caution");
    expect(liquidityCheck(49_999.99).level).toBe("Warning");
    expect(liquidityCheck(null).level).toBe("Warning");
  });

  it("Price freshness: 5 分以内 OK、1 時間以内 Caution、1 時間超 Warning", () => {
    expect(freshnessCheck("5m").level).toBe("OK");
    expect(freshnessCheck("15m").level).toBe("Caution");
    expect(freshnessCheck("30m").level).toBe("Caution");
    expect(freshnessCheck("1h").level).toBe("Caution");
    expect(freshnessCheck("over1h").level).toBe("Warning");
    expect(freshnessCheck(null).level).toBe("Caution");
  });

  it("Flow: 1 倍未満 OK、1 倍以上 Caution、10 倍以上 Warning。比が無ければ OK", () => {
    expect(flowCheck(0.99).level).toBe("OK");
    expect(flowCheck(1).level).toBe("Caution");
    expect(flowCheck(9.99).level).toBe("Caution");
    expect(flowCheck(10).level).toBe("Warning");
    expect(flowCheck(61.9).level).toBe("Warning");
    expect(flowCheck(null).level).toBe("OK");
  });

  const NOW = 1_800_000_000;
  const mult = (effectiveAt: number, next = 1.2) => effectiveMultiplier(1.1, next, effectiveAt, NOW);
  it("Next multiplier: 予定なし OK、24 時間以内に有効 Caution、有効時刻の前後 15 分 Warning", () => {
    expect(multiplierCheck(effectiveMultiplier(1.1, null, 0, NOW), NOW).level).toBe("OK");
    expect(multiplierCheck(mult(NOW + 3 * 86400), NOW).level).toBe("OK"); // 予定はあるが 24 時間より先
    expect(multiplierCheck(mult(NOW + 86400), NOW).level).toBe("Caution"); // ちょうど 24 時間
    expect(multiplierCheck(mult(NOW + 86400 + 1), NOW).level).toBe("OK");
    expect(multiplierCheck(mult(NOW + 901), NOW).level).toBe("Caution");
    expect(multiplierCheck(mult(NOW + 900), NOW).level).toBe("Warning");
    expect(multiplierCheck(mult(NOW + 60), NOW).level).toBe("Warning");
    // 有効時刻を過ぎた直後（15 分以内）も Warning、それより後は OK
    expect(multiplierCheck(mult(NOW - 899), NOW).level).toBe("Warning");
    expect(multiplierCheck(mult(NOW - 901), NOW).level).toBe("OK");
  });

  it("Market hours: 取引時間中 OK、時間外 Caution、休場 Warning（開始までの時間つき）", () => {
    const at = (iso: string) => marketCheck(Date.parse(iso));
    expect(at("2026-12-02T15:00:00Z").level).toBe("OK"); // 水 10:00 ET
    expect(at("2026-12-02T15:00:00Z").reason).toBe("Market open");
    expect(at("2026-12-02T12:00:00Z").level).toBe("Caution"); // 水 07:00 ET
    expect(at("2026-12-02T12:00:00Z").reason).toBe("Pre-market");
    expect(at("2026-12-02T22:00:00Z").reason).toBe("After hours"); // 17:00 ET
    const closed = at("2026-12-03T07:03:00Z"); // 木 02:03 ET → 9:30 ET まで 7h 27m
    expect(closed.level).toBe("Warning");
    expect(closed.reason).toBe("Outside regular and extended hours · Regular session in 7h 27m");
    // 2026-12-07 以降は夜間にも一部の取引所で取引があるので、「休場」「closed」と断定しない
    expect(closed.reason).not.toMatch(/closed/i);
    const weekend = at("2026-12-13T03:17:00Z"); // 土 22:17 ET（週末の取引がある時間帯）
    expect(weekend.level).toBe("Warning");
    expect(weekend.reason).not.toMatch(/closed/i);
  });

  it("休場日・週末をまたぐ「次の開始」", () => {
    // 2026-12-25（金・休場）→ 次は 12-28（月）9:30 ET = 14:30Z
    expect(marketInfo(Date.parse("2026-12-25T15:00:00Z")).opensInMin).toBe(Math.round((Date.parse("2026-12-28T14:30:00Z") - Date.parse("2026-12-25T15:00:00Z")) / 60000));
  });

  it("注意が要る項目の数（OK 以外）", () => {
    const items = [liquidityCheck(1e6), freshnessCheck("30m"), flowCheck(20), flowCheck(0)];
    expect(attentionCount(items)).toBe(2);
  });
});

describe("Size ladder の「Largest size with price impact under 0.30%」（Price impact で判定）", () => {
  const rows = (c: (number | null)[]) => ladderSizes(5_000).map((r, i) => ({ ...r, impactBps: c[i] }));

  it("入力額を含む昇順の 4 つ。入力額が $1k・$10k・$100k と同じなら 3 つ", () => {
    expect(ladderSizes(5_000).map((r) => r.usd)).toEqual([1_000, 5_000, 10_000, 100_000]);
    expect(ladderSizes(10_000).map((r) => r.usd)).toEqual([1_000, 10_000, 100_000]);
    expect(ladderSizes(5_000).find((r) => r.usd === 5_000)?.label).toBe("Your size");
  });

  it("Sell: 受取が参照より 0.30% 以内の低さ（−30 以上）までが対象。条件を満たす最大の額を返す", () => {
    // 1k: −5, 5k: −30（境界）, 10k: −31, 100k: 見積もりなし
    expect(largestWithin(rows([-5, -30, -31, null]), "sell")).toBe(5_000);
    expect(largestWithin(rows([-5, -10, -29.9, -120]), "sell")).toBe(10_000);
    expect(largestWithin(rows([-5, -10, -20, -30]), "sell")).toBe(100_000);
  });

  it("Buy: 支払が参照より 0.30% 以内の高さ（+30 以下）までが対象。符号が逆", () => {
    expect(largestWithin(rows([5, 30, 31, null]), "buy")).toBe(5_000);
    expect(largestWithin(rows([-40, 20, 40, 90]), "buy")).toBe(5_000); // 負（有利）の額も条件を満たす
  });

  it("1 つも満たさない・見積もりが 1 つも取れないときは null（none of the sizes checked）", () => {
    expect(largestWithin(rows([-31, -50, -90, -200]), "sell")).toBeNull();
    expect(largestWithin(rows([null, null, null, null]), "sell")).toBeNull();
  });

  it("不利な差の向き", () => {
    expect(adverseBps("sell", -42)).toBe(42);
    expect(adverseBps("buy", 42)).toBe(42);
    expect(THRESHOLDS.ladderPct).toBe(0.3);
  });
});

describe("Sell / Buy の費用の計算", () => {
  const m = effectiveMultiplier(1.10961, null, 0, 0);
  it("Sell: 受取が参照より低いと負。USD でも同じ向き", () => {
    // 10 トークン（decimals 6）= 11.0961 株。受取 $1,000.00、参照 $90.00 → 1 株あたり 90.1226 → 差 約 +0.14%（有利）
    const q = summarizeSell(1000, 10_000_000, 1_000_000_000, 6, m, 90);
    expect(q.shares).toBeCloseTo(11.0961, 4);
    expect(q.costBps).toBeCloseTo((1000 / 11.0961 / 90 - 1) * 1e4, 6);
    expect(q.costUsd).toBeCloseTo(1000 - 11.0961 * 90, 6);
    const worse = summarizeSell(1000, 10_000_000, 990_000_000, 6, m, 90.1226);
    expect(worse.costBps!).toBeLessThan(0);
    expect(worse.costUsd!).toBeLessThan(0);
  });
  it("Buy: 支払が参照より高いと正。参照が無ければ null", () => {
    const q = summarizeBuy(1000, 9_000_000, 6, m, 100); // 9 トークン = 9.98649 株 → 1 株 100.14
    expect(q.shares).toBeCloseTo(9 * 1.10961, 6);
    expect(q.pricePerShare).toBeCloseTo(1000 / (9 * 1.10961), 6);
    expect(q.costBps!).toBeGreaterThan(0);
    expect(q.costUsd!).toBeCloseTo(1000 - 9 * 1.10961 * 100, 6);
    expect(summarizeBuy(1000, 9_000_000, 6, m, null).costBps).toBeNull();
  });
});

describe("用語集とツールチップ", () => {
  it("WORDING の表の英語 1 行が、ツールチップと /glossary で同じ文", () => {
    expect(tip("Premium / Discount")).toBe("Premium: you could sell above the reference price. Discount: you could buy below the reference price. Decided by the Sell and Buy prices of a Pool quote (or, if none can be computed, a routed quote), not by the last trade and not by the midpoint of Sell and Buy.");
    expect(tip("Liquidity")).toBe("USD value of the tokens in the pool.");
    expect(GLOSSARY.length).toBeGreaterThanOrEqual(18);
    expect(new Set(GLOSSARY.map((g) => g[0])).size).toBe(GLOSSARY.length);
  });
  it("用語集の文に bps・旧表記を使わない", () => {
    for (const [, text] of GLOSSARY) expect(text).not.toMatch(/bps|\bband\b|Before correction|Scheduled change/);
  });
});
