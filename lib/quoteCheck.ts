// 範囲外（outside band）の行を、実際に取引できる価格（Jupiter の $1,000 の Sell と Buy の見積もり）で確かめる。
// プール価格（CoinGecko）は約定の少ないプールで古いことがある。見積もりの 1 株あたり（倍率を入れた値）の中央が参照価格の範囲の内側なら、
// 「割安・割高」は実在しない。呼び出しは背景で行い、一覧の応答を待たせない（後から埋まる）。
// 順番待ち: 範囲外の行を列に入れ、背景の枠（1 分 QUOTE_BG_PER_MIN 回）の中で、流動性の大きい順に 1 行（Sell + Buy の 2 回）ずつ確かめる。
// 枠を使い切ったら次の 1 分に続きから。1 回の更新あたりの行数の上限は無い（上限は 1 分 8 回・利用者優先・全体の 1 分 20 回・1 日 4,000 回）。
import { QUOTE_BG_PER_MIN, QUOTE_CHECK_TTL_MS, QUOTE_CHECK_USD, QUOTE_RETRY_MS, QUOTE_SHOW_MAX_MS } from "./params";
import { USDC_MINT, backgroundWaitMs, mergeSources, quoteBackground, sellAmountRaw, summarizeBuy, summarizeSell } from "./jupiter";
import type { Multiplier, QuoteCheck, QuoteSource } from "./types";

export { QUOTE_BG_PER_MIN, QUOTE_CHECK_TTL_MS, QUOTE_CHECK_USD, QUOTE_RETRY_MS };

/** 判定の確かめ（指示 26: 「割高」は参照より高く売れること、「割安」は参照より安く買えること。Sell と Buy の中央では決めない）。
 *  - confirmed: Sell > 参照 ×（1 + 信頼幅）→ Premium（quote-checked）／ Buy < 参照 ×（1 − 信頼幅）→ Discount（quote-checked）。decidingBps = その側の差
 *  - differ: どちらでもない → Pool and quote differ（プールの約定と見積もりが一致しない。経路の見積もりは約定を保証しないので In line には書き換えず、両方を出す）
 *  - unconfirmed: 実際に試して見積もりが取れない・経路なし → Not comparable（quote unavailable）。試していない行には使わない（試していない行は pending）
 *  mid の差は、見積もりの中央と参照価格の差（bps）。differ の行の「Quote」の % はこの値を出す */
export function decideByQuote(bandBps: number, refPrice: number, sellPerShare: number | null, buyPerShare: number | null): QuoteCheck {
  if (sellPerShare === null || buyPerShare === null || !(refPrice > 0)) {
    return { state: "unconfirmed", sellPerShare, buyPerShare, midPerShare: null, midDeviationBps: null };
  }
  const mid = (sellPerShare + buyPerShare) / 2;
  const midDev = (mid / refPrice - 1) * 1e4;
  const sellDev = (sellPerShare / refPrice - 1) * 1e4;
  const buyDev = (buyPerShare / refPrice - 1) * 1e4;
  const base = { sellPerShare, buyPerShare, midPerShare: mid, midDeviationBps: midDev, sellDeviationBps: sellDev, buyDeviationBps: buyDev };
  if (sellDev > bandBps) return { state: "confirmed", ...base, decidingBps: sellDev };
  if (buyDev < -bandBps) return { state: "confirmed", ...base, decidingBps: buyDev };
  return { state: "differ", ...base };
}

export type CheckTarget = { ticker: string; mint: string; poolPrice: number; decimals: number; multiplier: Multiplier; reserve: number };

/** 確かめた結果（1 株あたりの実効価格）。キャッシュするのは成功と経路なしだけ（失敗はキャッシュしない） */
type Cached = { at: number; sell: number | null; buy: number | null; source?: QuoteSource };
/** 順番待ちの 1 件。notBefore より前には取りに行かない（失敗後の取り直しの待ち） */
type Queued = CheckTarget & { notBefore: number };
/** 実際に試して取れなかった記録。final = 取り直しでも取れなかった（Not comparable を出す。QUOTE_CHECK_TTL_MS たつと消えて、次の 15 分の取り直しでまた試す） */
type Failure = { at: number; final: boolean };
type State = { cache: Map<string, Cached>; queue: Map<string, Queued>; inflight: Set<string>; failures: Map<string, Failure>; running: boolean };
const g = globalThis as unknown as { __qcheck?: State };
const st = (g.__qcheck ??= { cache: new Map(), queue: new Map(), inflight: new Set(), failures: new Map(), running: false });
st.queue ??= new Map();
st.failures ??= new Map();
st.running ??= false;
let gen = 0;

/** テスト用。進行中の順番待ちの処理は、世代が変わるので結果を書かずに終わる */
export const resetQuoteChecks = () => {
  gen++;
  st.running = false;
  st.cache.clear();
  st.queue.clear();
  st.inflight.clear();
  st.failures.clear();
};

/** キャッシュ内の確かめ（15 分以内）。無ければ undefined */
export function cachedCheck(ticker: string, now = Date.now()): { sell: number | null; buy: number | null } | undefined {
  const c = st.cache.get(ticker);
  return c && now - c.at < QUOTE_CHECK_TTL_MS ? { sell: c.sell, buy: c.buy } : undefined;
}

/** 前回までの確かめ（QUOTE_SHOW_MAX_MS 以内）。15 分を超えていても返す（取り直している間は前回の結果を出し続ける）。キーは銘柄だけ（価格・時刻は入れない）。
 *  fresh = 15 分以内（取り直し不要）、ageSec = 確かめてからの経過 */
export function lastCheck(ticker: string, now = Date.now()): { sell: number | null; buy: number | null; ageSec: number; fresh: boolean; source?: QuoteSource } | undefined {
  const c = st.cache.get(ticker);
  if (!c) return undefined;
  const age = Math.max(0, now - c.at);
  return age < QUOTE_SHOW_MAX_MS ? { sell: c.sell, buy: c.buy, ageSec: Math.floor(age / 1000), fresh: age < QUOTE_CHECK_TTL_MS, source: c.source } : undefined;
}

/** 実際に試して、取り直しでも取れなかったか（前回の結果が無い行の「quote unavailable」の根拠。試していない行は false） */
export function failedFinal(ticker: string, now = Date.now()): boolean {
  const f = st.failures.get(ticker);
  return !!f && f.final && now - f.at < QUOTE_CHECK_TTL_MS;
}

/** 順番待ちの列に入れる（待たない）。15 分以内の結果がある・順番待ち中・確認中・取り直しでも取れなかった（15 分以内）行は入れない。
 *  取り出しは流動性の大きい順。戻り値は新しく列に入れた銘柄 */
export function scheduleChecks(targets: CheckTarget[], now = Date.now()): string[] {
  const added: string[] = [];
  for (const t of targets) {
    if (cachedCheck(t.ticker, now) || st.inflight.has(t.ticker)) continue;
    const f = st.failures.get(t.ticker);
    if (f && now - f.at >= QUOTE_CHECK_TTL_MS) st.failures.delete(t.ticker); // 次の 15 分の取り直し
    else if (f?.final) continue;
    const q = st.queue.get(t.ticker);
    if (q) {
      st.queue.set(t.ticker, { ...t, notBefore: q.notBefore }); // 最新のプール価格・流動性に差し替える（順番は保つ）
      continue;
    }
    st.queue.set(t.ticker, { ...t, notBefore: 0 });
    added.push(t.ticker);
  }
  if (st.queue.size > 0) void drain();
  return added;
}

const sleep = (ms: number) =>
  new Promise<void>((done) => {
    const h = setTimeout(done, Math.max(1, ms));
    (h as { unref?: () => void }).unref?.();
  });

/** 順番待ちを 1 本の処理で順に片づける。枠（1 分 8 回）が 2 回分空くまで眠り、空いたら流動性の大きい順に 1 行 */
async function drain(): Promise<void> {
  if (st.running) return;
  st.running = true;
  const mine = gen;
  try {
    while (mine === gen && st.queue.size > 0) {
      const now = Date.now();
      const ready = [...st.queue.values()].filter((t) => t.notBefore <= now).sort((a, b) => b.reserve - a.reserve);
      if (ready.length === 0) {
        await sleep(Math.min(...[...st.queue.values()].map((t) => t.notBefore)) - now);
        continue;
      }
      const wait = backgroundWaitMs(now);
      if (wait > 0) {
        await sleep(wait);
        continue;
      }
      const t = ready[0];
      st.queue.delete(t.ticker);
      st.inflight.add(t.ticker);
      let outcome: "ok" | "failed" | "skipped" = "failed";
      try {
        outcome = await runCheck(t);
      } catch {
        outcome = "failed"; // 背景の確認の失敗は一覧に影響させない
      } finally {
        st.inflight.delete(t.ticker);
      }
      if (mine !== gen) return; // reset された（テスト）
      if (outcome === "ok") {
        st.failures.delete(t.ticker);
      } else if (outcome === "skipped") {
        // 道を譲った・全体の上限: 試していない。失敗にせず、少し待って列に戻す
        st.queue.set(t.ticker, { ...t, notBefore: Date.now() + 5_000 });
      } else if (!st.failures.get(t.ticker) || st.failures.get(t.ticker)?.final) {
        // 実際に試して取れなかった: 1 分後に 1 回だけ取り直す
        const at = Date.now();
        st.failures.set(t.ticker, { at, final: false });
        st.queue.set(t.ticker, { ...t, notBefore: at + QUOTE_RETRY_MS });
      } else {
        st.failures.set(t.ticker, { at: Date.now(), final: true }); // 取り直しでも取れなかった → Not comparable（quote unavailable）
      }
    }
  } finally {
    if (mine === gen) st.running = false;
  }
}

async function runCheck(t: CheckTarget): Promise<"ok" | "failed" | "skipped"> {
  const raw = sellAmountRaw(QUOTE_CHECK_USD, t.poolPrice, t.decimals);
  const sell = await quoteBackground(t.mint, USDC_MINT, raw);
  if (sell === null) return "skipped";
  const buy = await quoteBackground(USDC_MINT, t.mint, Math.round(QUOTE_CHECK_USD * 1e6));
  if (buy === null) return "skipped";
  if (sell.reason === "unavailable" || buy.reason === "unavailable") return "failed"; // 実際に試して取れなかった（キャッシュしない）
  const s = sell.out === null ? null : summarizeSell(QUOTE_CHECK_USD, raw, sell.out, t.decimals, t.multiplier, null).pricePerShare;
  const b = buy.out === null ? null : summarizeBuy(QUOTE_CHECK_USD, buy.out, t.decimals, t.multiplier, null).pricePerShare;
  st.cache.set(t.ticker, { at: Date.now(), sell: s, buy: b, source: mergeSources(sell.source, buy.source) }); // 経路なし（null）もキャッシュ
  return "ok";
}
