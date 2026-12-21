// 取引前の確認（Checks 5 項目）と Size ladder。事実と数値だけを返す（売れ・買え・待て、とは言わない）。
import type { TradeBucket } from "./band";
import { marketInfo } from "./fairvalue";
import { THRESHOLDS } from "./params";
import { durationLabel } from "./format";
import type { Multiplier } from "./types";

export type Level = "OK" | "Caution" | "Warning";
export type CheckItem = { key: "market" | "liquidity" | "freshness" | "multiplier" | "flow"; name: string; level: Level; reason: string };

export { THRESHOLDS };

const usdK = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(2)}M` : `$${Math.round(x).toLocaleString("en-US")}`);

/** 深さの額の短い表記: $17k・$1.2M（桁をそろえて読み取りやすく。近似であることを about で添える） */
export const usdShort = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${Math.round(x / 1e3)}k` : `$${Math.round(x)}`);

export function marketCheck(nowMs: number): CheckItem {
  const mi = marketInfo(nowMs);
  if (mi.label === "Market open") return { key: "market", name: "Market hours", level: "OK", reason: "Market open" };
  if (mi.label === "Outside regular and extended hours")
    return {
      key: "market",
      name: "Market hours",
      level: "Warning",
      reason: mi.opensInMin === null ? "Outside regular and extended hours" : `Outside regular and extended hours · Regular session in ${durationLabel(mi.opensInMin)}`,
    };
  return { key: "market", name: "Market hours", level: "Caution", reason: mi.label };
}

/** 採用プールの流動性（USD）。境界: 500,000 以上 OK、50,000 以上 Caution、未満 Warning */
export function liquidityCheck(liquidityUsd: number | null, state: "onchain" | "empty" | "unverified" | "verifying" | null = null, within1pct: { usd: number; atLeast: boolean } | null = null): CheckItem {
  const name = "Liquidity (main pool)";
  if (liquidityUsd === null) return { key: "liquidity", name, level: "Warning", reason: "Liquidity unavailable" };
  const l: Level = liquidityUsd >= THRESHOLDS.liquidityOk ? "OK" : liquidityUsd >= THRESHOLDS.liquidityCaution ? "Caution" : "Warning";
  // Pool quote で計算できたときだけ、価格の ±1% 以内の額を足す（Sell 側と Buy 側の小さいほう。読んだ範囲で届かなければ more than）
  const near = within1pct ? ` · ${within1pct.atLeast ? "more than" : "about"} ${usdShort(within1pct.usd)} within ±1%` : "";
  return { key: "liquidity", name, level: l, reason: `${usdK(liquidityUsd)} in the main pool${state === "onchain" ? " (verified onchain)" : state === "empty" ? " (onchain; the displayed figure is much higher)" : state === "unverified" ? " (displayed value; not verified onchain)" : state === "verifying" ? " (displayed value; verifying onchain)" : ""}${near}` };
}

/** 最後の約定。5 分以内 OK、1 時間以内 Caution、1 時間超 Warning */
export function freshnessCheck(b: TradeBucket): CheckItem {
  const name = "Price freshness (last trade)";
  if (b === "5m") return { key: "freshness", name, level: "OK", reason: "Last trade within 5 minutes" };
  if (b === "15m" || b === "30m" || b === "1h") return { key: "freshness", name, level: "Caution", reason: `Last trade within ${b === "15m" ? "15 minutes" : b === "30m" ? "30 minutes" : "1 hour"}` };
  if (b === "over1h") return { key: "freshness", name, level: "Warning", reason: "No trade in the last hour" };
  return { key: "freshness", name, level: "Caution", reason: "Last trade time unavailable" };
}

/** 倍率。予定なし OK、24 時間以内に有効 Caution、有効時刻の前後 15 分 Warning */
export function multiplierCheck(m: Multiplier | null, nowSec: number): CheckItem {
  const name = "Next multiplier";
  if (!m) return { key: "multiplier", name, level: "Caution", reason: "Multiplier unavailable" };
  const dt = m.effectiveAt > 0 ? m.effectiveAt - nowSec : null;
  if (dt !== null && Math.abs(dt) <= THRESHOLDS.multiplierWindowSec && (m.pending || dt <= 0))
    return {
      key: "multiplier",
      name,
      level: "Warning",
      reason: dt > 0 ? `New multiplier ${m.next?.toFixed(5)} activates in ${durationLabel(dt / 60)}` : `New multiplier activated ${durationLabel(-dt / 60)} ago`,
    };
  if (!m.pending) return { key: "multiplier", name, level: "OK", reason: "No change scheduled" };
  const soon = (dt ?? Infinity) <= THRESHOLDS.multiplierSoonSec;
  return {
    key: "multiplier",
    name,
    level: soon ? "Caution" : "OK",
    reason: `${m.next?.toFixed(5)} activates in ${durationLabel((dt ?? 0) / 60)}${soon ? "" : " (not within 24 hours)"}`,
  };
}

/** このトークンを通る流れ（Turnover vs liquidity）。1 倍未満 OK、1 倍以上 Caution、10 倍以上 Warning。比が出せないときは流れが無いものとして OK */
export function flowCheck(ratio: number | null): CheckItem {
  const name = "Flow through this token (turnover vs liquidity)";
  if (ratio === null) return { key: "flow", name, level: "OK", reason: "No flow data for pools paired against this token" };
  const l: Level = ratio >= THRESHOLDS.turnoverWarning ? "Warning" : ratio >= THRESHOLDS.turnoverCaution ? "Caution" : "OK";
  return { key: "flow", name, level: l, reason: `${ratio.toFixed(1)}× turnover vs liquidity` };
}

export function attentionCount(items: CheckItem[]): number {
  return items.filter((c) => c.level !== "OK").length;
}

export type LadderRow = { usd: number; label: string; impactBps: number | null };

/** Size ladder の行。向きにかかわらず「不利な差」で判定する: Sell は受取が参照より低い、Buy は支払が参照より高い */
export const adverseBps = (side: "sell" | "buy", costBps: number): number => (side === "sell" ? -costBps : costBps);

/** 4 つの額のうち、Price impact（採用プールの現在価格からの不利な動き）が 0.30% 以内の最大の額。見積もりが取れない額は数えない。無ければ null */
export function largestWithin(rows: LadderRow[], side: "sell" | "buy", limitPct = THRESHOLDS.ladderPct): number | null {
  let best: number | null = null;
  for (const r of rows) {
    if (r.impactBps === null) continue;
    if (adverseBps(side, r.impactBps) <= limitPct * 100 && (best === null || r.usd > best)) best = r.usd;
  }
  return best;
}

/** 入力額を含む 4 つの額（重複は 1 つにまとめ、昇順） */
export function ladderSizes(amountUsd: number): { usd: number; label: string }[] {
  const base = [1_000, 10_000, 100_000];
  const set = new Map<number, string>(base.map((x) => [x, ""]));
  set.set(amountUsd, "Your size");
  return [...set.entries()].sort((a, b) => a[0] - b[0]).map(([usd, label]) => ({ usd, label }));
}
