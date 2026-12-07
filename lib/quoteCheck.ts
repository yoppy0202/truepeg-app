// 範囲外（outside band）の行を、実際に取引できる価格（Jupiter の $1,000 の Sell と Buy の見積もり）で確かめる。
// プール価格（CoinGecko）は約定の少ないプールで古いことがある。見積もりの 1 株あたり（倍率を入れた値）の中央が参照価格の範囲の内側なら、
// 「割安・割高」は実在しない。呼び出しは背景で行い、一覧の応答を待たせない（後から埋まる）。
import { QUOTE_BG_PER_MIN, QUOTE_CHECK_MAX_ROWS, QUOTE_CHECK_TTL_MS, QUOTE_CHECK_USD, QUOTE_SHOW_MAX_MS } from "./params";
import { USDC_MINT, quoteBackground, sellAmountRaw, summarizeBuy, summarizeSell } from "./jupiter";
import type { Multiplier, QuoteCheck } from "./types";

export { QUOTE_BG_PER_MIN, QUOTE_CHECK_MAX_ROWS, QUOTE_CHECK_TTL_MS, QUOTE_CHECK_USD };

/** 判定の確かめ。
 *  - in-line: 見積もりの中央が範囲（band）の内側 → In line（プール価格が古い）
 *  - confirmed: 中央が、プール価格の差と同じ向きに範囲の外 → Premium / Discount（見積もりで確認済み）
 *  - unconfirmed: 見積もりが取れない・経路なし → 判定はそのまま出すが「unconfirmed」
 *  - disagree: 見積もりは取れたが、中央がプール価格と逆向きに範囲の外 → 判定は出さない（Not comparable。理由 pool price and quote disagree）
 *  mid の差は、見積もりの中央と参照価格の差（bps）。一覧の % はこの値を出す */
export function decideByQuote(poolDevBps: number, bandBps: number, refPrice: number, sellPerShare: number | null, buyPerShare: number | null): QuoteCheck {
  if (sellPerShare === null || buyPerShare === null || !(refPrice > 0)) {
    return { state: "unconfirmed", sellPerShare, buyPerShare, midPerShare: null, midDeviationBps: null };
  }
  const mid = (sellPerShare + buyPerShare) / 2;
  const midDev = (mid / refPrice - 1) * 1e4;
  const state = Math.abs(midDev) <= bandBps ? "in-line" : Math.sign(midDev) === Math.sign(poolDevBps) ? "confirmed" : "disagree";
  return { state, sellPerShare, buyPerShare, midPerShare: mid, midDeviationBps: midDev };
}

export { QUOTE_NOTE_IN_LINE, WHY_DISAGREE } from "./quoteNotes";

/** 確かめた結果（1 株あたりの実効価格）。キャッシュするのは成功と経路なしだけ（失敗はキャッシュしない） */
type Cached = { at: number; sell: number | null; buy: number | null };
const g = globalThis as unknown as { __qcheck?: { cache: Map<string, Cached>; inflight: Set<string> } };
const st = (g.__qcheck ??= { cache: new Map(), inflight: new Set() });

export const resetQuoteChecks = () => {
  st.cache.clear();
  st.inflight.clear();
};

/** キャッシュ内の確かめ（15 分以内）。無ければ undefined */
export function cachedCheck(ticker: string, now = Date.now()): { sell: number | null; buy: number | null } | undefined {
  const c = st.cache.get(ticker);
  return c && now - c.at < QUOTE_CHECK_TTL_MS ? { sell: c.sell, buy: c.buy } : undefined;
}

/** 前回までの確かめ（QUOTE_SHOW_MAX_MS 以内）。15 分を超えていても返す（取り直している間は前回の結果を出し続ける）。キーは銘柄だけ（価格・時刻は入れない）。
 *  fresh = 15 分以内（取り直し不要）、ageSec = 確かめてからの経過 */
export function lastCheck(ticker: string, now = Date.now()): { sell: number | null; buy: number | null; ageSec: number; fresh: boolean } | undefined {
  const c = st.cache.get(ticker);
  if (!c) return undefined;
  const age = Math.max(0, now - c.at);
  return age < QUOTE_SHOW_MAX_MS ? { sell: c.sell, buy: c.buy, ageSec: Math.floor(age / 1000), fresh: age < QUOTE_CHECK_TTL_MS } : undefined;
}

export type CheckTarget = { ticker: string; mint: string; poolPrice: number; decimals: number; multiplier: Multiplier; reserve: number };

/** 対象のうち、キャッシュに無いものを背景で確かめる（待たない）。流動性の大きい順に最大 QUOTE_CHECK_MAX_ROWS 行 */
export function scheduleChecks(targets: CheckTarget[], now = Date.now()): string[] {
  const picked = [...targets].sort((a, b) => b.reserve - a.reserve).slice(0, QUOTE_CHECK_MAX_ROWS);
  const todo = picked.filter((t) => !cachedCheck(t.ticker, now) && !st.inflight.has(t.ticker));
  if (todo.length > 0) {
    for (const t of todo) st.inflight.add(t.ticker);
    void (async () => {
      for (const t of todo) {
        try {
          await runCheck(t);
        } catch {
          // 背景の確認の失敗は一覧に影響させない（次の更新でやり直す）
        } finally {
          st.inflight.delete(t.ticker);
        }
      }
    })();
  }
  return picked.map((t) => t.ticker);
}

async function runCheck(t: CheckTarget): Promise<void> {
  const raw = sellAmountRaw(QUOTE_CHECK_USD, t.poolPrice, t.decimals);
  const sell = await quoteBackground(t.mint, USDC_MINT, raw);
  if (sell === null) return; // 道を譲った・上限: やらなかった（キャッシュしない。次の更新でやり直す）
  const buy = await quoteBackground(USDC_MINT, t.mint, Math.round(QUOTE_CHECK_USD * 1e6));
  if (buy === null) return;
  if (sell.reason === "unavailable" || buy.reason === "unavailable") return; // 失敗はキャッシュしない
  const s = sell.out === null ? null : summarizeSell(QUOTE_CHECK_USD, raw, sell.out, t.decimals, t.multiplier, null).pricePerShare;
  const b = buy.out === null ? null : summarizeBuy(QUOTE_CHECK_USD, buy.out, t.decimals, t.multiplier, null).pricePerShare;
  st.cache.set(t.ticker, { at: Date.now(), sell: s, buy: b }); // 経路なし（null）もキャッシュ
}
