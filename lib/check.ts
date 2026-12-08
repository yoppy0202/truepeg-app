// 取引前の確認のサーバー側。CoinGecko の追加呼び出しはしない（一覧の組・倍率・資金の流れは既存のキャッシュを使う）。
// Jupiter の見積もりは 1 件ずつ別の呼び出しにする（画面が取れた分から表示するため）。
import type { VerdictLabel } from "./band";
import { labelOf } from "./boardView";
import type { Sustain } from "./sustain";
import { buildBoard, mintInfos } from "./board";
import {
  attentionCount,
  flowCheck,
  freshnessCheck,
  liquidityCheck,
  marketCheck,
  multiplierCheck,
  type CheckItem,
} from "./checks";
import { getFlow } from "./flow";
import { quoteBuyRaw, quoteSellRaw, sellAmountRaw, summarizeBuy, summarizeSell, type SizeQuote } from "./jupiter";
import { getPoolQuote } from "./poolQuote";
import { isSidesNote } from "./poolQuoteVerdict";
import type { BoardRow } from "./types";

export type Side = "sell" | "buy";
export const MAX_USD = 1_000_000;

export function parseSize(sideRaw: string | null, amountRaw: string | null): { side: Side; usd: number } | null {
  const side = sideRaw === "sell" || sideRaw === "buy" ? sideRaw : null;
  const usd = Number(amountRaw);
  if (!side || !Number.isFinite(usd) || usd < 1 || usd > MAX_USD) return null;
  return { side, usd };
}

export type CheckBase = {
  ticker: string;
  mint: string;
  asOf: number;
  stale: boolean;
  /** 先物の参照が取れていない（参照価格との比較だけ unavailable。見積もり・流動性・倍率は出す） */
  refUnavailable: boolean;
  checks: CheckItem[];
  attention: number;
  /** 一覧と同じ判定（In line / Premium / Discount / Not comparable） */
  verdict: VerdictLabel;
  /** 範囲外が続いている時間（Premium / Discount / Watching のとき） */
  sustain: Sustain | null;
  deviationBps: number | null;
  /** 判定が Differ のとき、見積もりの中央での差（bps）。それ以外は null */
  quoteDeviationBps: number | null;
  /** 判定が Pool quote（プールの状態から計算）で決まった（チップの横に「onchain」と注記） */
  onchain: boolean;
  onchainNote?: "routed-closer" | "between" | "within";
  /** onchain の In line の行（between）で出す、Pool quote の Sell・Buy と参照の差（bps）とプールの手数料 */
  poolSides?: { sellBps: number; buyBps: number; feeRate: number | null } | null;
  /** 信頼区間の幅（内部単位 1/100 %）。参照が無ければ null */
  bandBps: number | null;
  referencePrice: number | null;
  pricePerShare: number | null;
};

async function findRow(ticker: string): Promise<{ row: BoardRow; asOf: number; stale: boolean; refUnavailable: boolean } | null> {
  const board = await buildBoard();
  const row = board.rows.find((r) => r.ticker.toLowerCase() === ticker.toLowerCase());
  return row ? { row, asOf: board.asOf, stale: board.stale, refUnavailable: board.refUnavailable } : null;
}

export async function getCheckBase(ticker: string, nowMs = Date.now()): Promise<CheckBase | null> {
  let found = await findRow(ticker);
  if (!found) return null;
  // Pool quote: 開いたとき計算する（2 分キャッシュ。Raydium CLMM だけ）。±1% 以内の額を流動性の項目に足す。範囲外の行は、計算できたら一覧と同じ表で判定し直す
  let within1pct: { usd: number; atLeast: boolean } | null = null;
  const r0 = found.row;
  if (r0.poolPrice && r0.multiplier && !r0.thinPool) {
    try {
      const info = (await mintInfos([r0.mint])).get(r0.mint);
      if (info) {
        const out = await getPoolQuote({ ticker: r0.ticker, pool: r0.poolAddress, mint: r0.mint, poolPrice: r0.poolPrice, decimals: info.decimals, multiplier: r0.multiplier, reserve: r0.reserveUsd ?? 0 }, { depth: true });
        if (out.ok) within1pct = out.q.within1pct ?? null;
        if (r0.poolQuote) found = (await findRow(ticker)) ?? found; // 範囲外の行: いま計算した結果を判定に入れ直す
      }
    } catch {
      // 失敗しても、確認の他の項目は出す（±1% の額が付かないだけ）
    }
  }
  const { row } = found;
  let ratio: number | null = null;
  try {
    ratio = (await getFlow()).stocks.find((s) => s.mint === row.mint)?.ratio ?? null;
  } catch {
    ratio = null;
  }
  const checks = [
    marketCheck(nowMs),
    liquidityCheck(row.reserveUsd, row.liquidityState, within1pct),
    freshnessCheck(row.poolLastTrade),
    multiplierCheck(row.multiplier, Math.floor(nowMs / 1000)),
    flowCheck(ratio),
  ];
  return {
    ticker: row.ticker,
    mint: row.mint,
    asOf: found.asOf,
    stale: found.stale,
    refUnavailable: found.refUnavailable,
    checks,
    attention: attentionCount(checks),
    verdict: labelOf(row),
    sustain: row.sustain ?? null,
    deviationBps: row.deviationBps,
    quoteDeviationBps: row.verdict === "differ" ? (row.quote?.midDeviationBps ?? null) : null,
    onchain: !!row.onchain,
    onchainNote: row.onchainNote,
    poolSides:
      isSidesNote(row.onchainNote) && row.poolQuote?.state === "ok" && row.reference && row.poolQuote.sellPerShare && row.poolQuote.buyPerShare
        ? { sellBps: (row.poolQuote.sellPerShare / row.reference.price - 1) * 1e4, buyBps: (row.poolQuote.buyPerShare / row.reference.price - 1) * 1e4, feeRate: row.poolQuote.feeRate ?? null }
        : null,
    bandBps: row.bandBps,
    referencePrice: row.reference?.price ?? null,
    pricePerShare: row.perShare,
  };
}

export type QuoteOutcome = { ok: true; quote: SizeQuote } | { ok: false; reason: "No route at this size" | "Quote unavailable"; /** 失敗の種別（記録・調査用） */ why?: string };

/** ある額の見積もり 1 件。Sell はトークン → USDC、Buy は USDC → トークン */
export async function quoteSize(ticker: string, side: Side, usd: number): Promise<QuoteOutcome | null> {
  const found = await findRow(ticker);
  if (!found) return null;
  const { row } = found;
  const info = (await mintInfos([row.mint])).get(row.mint);
  const m = info?.multiplier ?? row.multiplier;
  if (!info || !m || !row.poolPrice) return { ok: false, reason: "Quote unavailable", why: !info ? "no mint info" : !m ? "no multiplier" : "no pool price" };
  const refPrice = row.reference?.price ?? null;
  if (side === "sell") {
    const raw = sellAmountRaw(usd, row.poolPrice, info.decimals);
    const r = await quoteSellRaw(row.mint, raw);
    if (r.out === null) return { ok: false, reason: r.reason === "insufficient liquidity" ? "No route at this size" : "Quote unavailable", why: r.why };
    return { ok: true, quote: { ...summarizeSell(usd, raw, r.out, info.decimals, m, refPrice, row.perShare), source: r.source } };
  }
  const r = await quoteBuyRaw(row.mint, Math.round(usd * 1e6));
  if (r.out === null) return { ok: false, reason: r.reason === "insufficient liquidity" ? "No route at this size" : "Quote unavailable", why: r.why };
  return { ok: true, quote: { ...summarizeBuy(usd, r.out, info.decimals, m, refPrice, row.perShare), source: r.source } };
}
