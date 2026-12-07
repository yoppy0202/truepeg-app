// Jupiter の売り見積もり（出口コストの表示だけに使う）。
// 現行の Swap API: GET https://api.jup.ag/swap/v2/order（キー無しで見積もり可。キー無しは約 0.5 回/秒 → 2.2 秒あけて直列に呼ぶ）。
// 失敗したら null（呼び出し側が「見積もり不可」と出す）。値は作らない。
import { takeGlobal } from "./limits";
import { QUOTE_BG_PER_MIN } from "./params";
import type { Multiplier, QuoteSource } from "./types";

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
export type QuoteResult = { out: number | null; reason: "insufficient liquidity" | "unavailable" | null; why?: FailWhy; /** 出どころ（取れたときだけ） */ source?: QuoteSource };

/** 見積もりから RFQ（jupiterz。マーケットメイカーの提示で、拒否権つき）を除く。確約でない提示を、判定の根拠にしない（指示 22） */
export const EXCLUDE_ROUTERS = "jupiterz";

/** /swap/v2/order の応答から出どころを取り出す（値は応答のまま。無い項目は空） */
export function sourceOf(body: { router?: unknown; maker?: unknown; routePlan?: unknown } | null): QuoteSource | undefined {
  if (!body) return undefined;
  const plan = Array.isArray(body.routePlan) ? (body.routePlan as { swapInfo?: { label?: unknown } }[]) : [];
  const labels = plan.map((p) => p?.swapInfo?.label).filter((l): l is string => typeof l === "string" && l.length > 0);
  const routers = typeof body.router === "string" && body.router ? [body.router] : [];
  const maker = typeof body.maker === "string" && body.maker.length > 0;
  return routers.length === 0 && labels.length === 0 && !maker ? undefined : { routers, labels, maker };
}

/** Sell と Buy の出どころを 1 つにまとめる（重複なし。順序は出現順） */
export function mergeSources(...xs: (QuoteSource | undefined)[]): QuoteSource | undefined {
  const ys = xs.filter((x): x is QuoteSource => !!x);
  if (ys.length === 0) return undefined;
  const uniq = (a: string[]) => [...new Set(a)];
  return { routers: uniq(ys.flatMap((y) => y.routers)), labels: uniq(ys.flatMap((y) => y.labels)), maker: ys.some((y) => y.maker) };
}

const g = globalThis as unknown as {
  __jup?: { chain: Promise<unknown>; cache: Map<string, { at: number; r: QuoteResult }> };
  __jupBg?: { times: number[]; lastUserAt: number; userInflight: number };
  __jupStats?: { calls: number; ok: number; failed: Partial<Record<FailWhy, number>>; busy: number };
};
const st = (g.__jup ??= { chain: Promise.resolve(), cache: new Map() });

// 背景の確認（一覧の判定を見積もりで確かめる）は、利用者の見積もりに道を譲る。1 分あたり QUOTE_BG_PER_MIN 回まで。全体の上限（20 回/分）は変えない
const bg = (g.__jupBg ??= { times: [], lastUserAt: 0, userInflight: 0 });
/** 利用者の見積もりが直近これだけの間にあったら、背景の確認はやらない */
export const BG_YIELD_MS = 10_000;
export function backgroundAllowed(now = Date.now(), perMin = QUOTE_BG_PER_MIN): boolean {
  if (bg.userInflight > 0 || now - bg.lastUserAt < BG_YIELD_MS) return false;
  bg.times = bg.times.filter((t) => now - t < 60_000);
  return bg.times.length < perMin;
}
/** 背景の見積もりを need 回（既定 2 = Sell + Buy）続けて出せるようになるまでの待ち（ミリ秒）。出せるなら 0。
 *  利用者の見積もりが進行中なら 2 秒おきに見直す。順番待ちの処理が、枠が空くまで眠る長さに使う */
export function backgroundWaitMs(now = Date.now(), need = 2, perMin = QUOTE_BG_PER_MIN): number {
  if (bg.userInflight > 0) return 2_000;
  const yieldLeft = BG_YIELD_MS - (now - bg.lastUserAt);
  if (yieldLeft > 0) return yieldLeft;
  bg.times = bg.times.filter((t) => now - t < 60_000);
  return waitForSlots(bg.times, now, need, perMin);
}
/** 直近 1 分の呼び出し時刻（古い順）から、need 回分の枠が空くまでの待ち（ミリ秒）。空いていれば 0（純関数。テスト用に分けてある） */
export function waitForSlots(times: number[], now: number, need: number, perMin: number): number {
  const live = times.filter((t) => now - t < 60_000);
  const over = live.length + need - perMin;
  return over <= 0 ? 0 : Math.max(1, live[over - 1] + 60_000 - now + 50);
}
/** テスト用 */
export const resetBackground = () => {
  bg.times = [];
  bg.lastUserAt = 0;
  bg.userInflight = 0;
};

/** 背景の見積もり。道を譲る・1 分の上限・全体の上限のどれかに当たったら null（やらなかった。失敗ではない） */
export function quoteBackground(inputMint: string, outputMint: string, amountRaw: number): Promise<QuoteResult | null> {
  const key = `${inputMint}:${outputMint}:${amountRaw}`;
  const hit = st.cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.r);
  if (!backgroundAllowed()) return Promise.resolve(null);
  bg.times.push(Date.now());
  return quoteRaw(inputMint, outputMint, amountRaw, true).catch(() => null);
}

/** 売り見積もり（USDC の最小単位）。失敗・経路なしは null。同じ入力は 60 秒キャッシュ、呼び出しは全体で直列 */
export function quoteSellRaw(mint: string, amountRaw: number): Promise<QuoteResult> {
  return quoteRaw(mint, USDC_MINT, amountRaw);
}

/** 買い見積もり: USDC（最小単位）→ トークン。out はトークンの最小単位 */
export function quoteBuyRaw(mint: string, usdcRaw: number): Promise<QuoteResult> {
  return quoteRaw(USDC_MINT, mint, usdcRaw);
}

/** 失敗の種別（サーバー側の記録用。URL・キー・利用者のアドレスは含めない） */
export type FailWhy = "http 429" | "http 4xx" | "http 5xx" | "timeout" | "network" | "format" | "no route";

/** この起動からの Jupiter 呼び出しの記録（/api/budget で見る。原因の特定用） */
export const jupiterStats = (): { calls: number; ok: number; failed: Partial<Record<FailWhy, number>>; busy: number } => (g.__jupStats ??= { calls: 0, ok: 0, failed: {}, busy: 0 });

/** 失敗の種別を決める。経路が無い（insufficient liquidity など）は結果であって失敗ではない */
export function classifyFailure(status: number | null, body: { error?: string } | null, thrown: unknown): FailWhy | null {
  if (thrown !== null && thrown !== undefined) {
    const name = (thrown as { name?: string }).name;
    return name === "TimeoutError" || name === "AbortError" ? "timeout" : "network";
  }
  if (status === null) return "network";
  if (/insufficient liquidity|no route|could not find any route/i.test(body?.error ?? "")) return "no route";
  if (status === 429) return "http 429";
  if (status >= 500) return "http 5xx";
  if (status >= 400) return "http 4xx";
  return null;
}

/**
 * 見積もり 1 件。同じ（入力・出力・数量）は 60 秒キャッシュ（失敗はキャッシュしない: 一時的な失敗を 1 分間そのまま返さないため）、
 * 呼び出しは全体で直列（2.2 秒あけて約 0.45 回/秒 < 0.5 回/秒）
 */
export function quoteRaw(inputMint: string, outputMint: string, amountRaw: number, background = false): Promise<QuoteResult> {
  const key = `${inputMint}:${outputMint}:${amountRaw}`;
  const hit = st.cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.r);
  try {
    takeGlobal("jupiter"); // キャッシュに無い見積もりだけ数える。全利用者の合計が上限を超えたら Busy（busy, try again later）
  } catch (e) {
    jupiterStats().busy++;
    console.warn("[jupiter] quote refused: global limit");
    throw e;
  }
  if (!background) {
    bg.lastUserAt = Date.now();
    bg.userInflight++;
  }
  const run = async (): Promise<QuoteResult> => {
    const stats = jupiterStats();
    stats.calls++;
    let r: QuoteResult = { out: null, reason: "unavailable", why: "network" };
    let status: number | null = null;
    let body = null as { outAmount?: string; error?: string; router?: unknown; maker?: unknown; routePlan?: unknown } | null;
    try {
      const res = await fetch(`${BASE}?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amountRaw}&excludeRouters=${EXCLUDE_ROUTERS}`, {
        headers: { accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      status = res.status;
      body = (await res.json().catch(() => null)) as typeof body;
      const n = Number(body?.outAmount);
      if (res.ok && Number.isFinite(n) && n > 0) r = { out: n, reason: null, source: sourceOf(body) };
      else {
        const why = body === null && res.ok ? "format" : classifyFailure(status, body, null);
        r = why === "no route" ? { out: null, reason: "insufficient liquidity", why } : { out: null, reason: "unavailable", why: why ?? "format" };
      }
    } catch (e) {
      r = { out: null, reason: "unavailable", why: classifyFailure(status, body, e) ?? "network" };
    }
    if (r.out !== null) stats.ok++;
    else if (r.why) {
      stats.failed[r.why] = (stats.failed[r.why] ?? 0) + 1;
      // 失敗の種別だけを残す。URL・キー・利用者のアドレスは出さない（数量は粒度が粗く、利用者を特定しない）
      console.warn(`[jupiter] quote ${r.why === "no route" ? "no route" : "failed"}: ${r.why}${status ? ` (status ${status})` : ""}`);
    }
    // 成功と「経路なし」だけキャッシュする。通信・混雑・時間切れの失敗は、次の要求でやり直せるようにキャッシュしない
    if (r.reason !== "unavailable") st.cache.set(key, { at: Date.now(), r });
    await new Promise((done) => setTimeout(done, MIN_GAP_MS));
    return r;
  };
  const p = st.chain.then(run, run);
  st.chain = p;
  if (!background) void p.finally(() => bg.userInflight--);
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
  /** この見積もりの出どころ（router・各段のラベル・maker の有無）。取れていれば */
  source?: QuoteSource;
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
