// Pool quote: プールの状態（口座の中身）から、$1,000 の Sell・Buy の受取量と、価格の近くの深さを計算する（Raydium CLMM だけ）。
// 読み取りだけ（getMultipleAccounts）。署名・送信なし。計算は lib/clmm.ts（BigInt・プログラムと同じ丸め）。
// 費用: 1 回の計算で RPC 1〜2 回（初回は 2〜3 回）、約 75〜150KB。RPC は Jupiter とは別枠（lib/limits.ts の poolQuoteRpc: 1 分 20 回・1 日 1,500 回）。
// 計算してよい場面: 一覧は「プール価格が範囲外で、約定と流動性の条件を通った行」だけ（背景の順番待ち）、詳細・Check a trade は開いたとき。全銘柄は定期的には計算しない。
import { createHash } from "node:crypto";
import {
  CLMM_PROGRAM,
  EXT_TRANSFER_FEE_CONFIG,
  Insufficient,
  MAX_SQRT_PRICE_X64,
  MIN_SQRT_PRICE_X64,
  Unavailable,
  b58encode,
  bitmapExtensionAddress,
  mintExtensionTypes,
  parseAmmConfig,
  parseBitmapExtension,
  parsePool,
  parseTickArray,
  plannedArrayStarts,
  simulateSwap,
  tickArrayAddress,
  type BitmapExtension,
  type PoolParsed,
  type TickArray,
} from "./clmm";
import { summarizeBuy, summarizeSell } from "./jupiter";
import { Busy, GLOBAL_LIMITS, redact, takeGlobal } from "./limits";
import { STABLE_MINTS } from "./onchain";
import { POOL_QUOTE_DETAIL_TTL_MS, POOL_QUOTE_GAP_MS, POOL_QUOTE_RETRY_MS, POOL_QUOTE_SHOW_MAX_MS, POOL_QUOTE_TTL_MS, POOL_STATIC_TTL_MS, QUOTE_CHECK_USD } from "./params";
import { rpc } from "./solana";
import type { DepthRow, DepthSide, Multiplier } from "./types";

export type PoolQuoteTarget = { ticker: string; pool: string; mint: string; poolPrice: number; decimals: number; multiplier: Multiplier; reserve: number };

export type PoolQuote = {
  sellPerShare: number;
  buyPerShare: number;
  midPerShare: number;
  /** 使った手数料率（分数）。AmmConfig の trade_fee_rate ÷ 1e6 */
  feeRate: number;
  ticksCrossed: { sell: number; buy: number };
  /** この計算で読んだ口座の数（重複なし） */
  accountsRead: number;
  rpcCalls: number;
  slot: number;
  depth?: DepthRow[];
  /** ±1% の額の要約（Sell 側と Buy 側のうち小さいほう）。atLeast のとき「more than」 */
  within1pct?: { usd: number; atLeast: boolean };
};
export type PoolQuoteFail = { kind: "unsupported-dex" | "unsupported-token" | "failed"; why: string };
export type PoolQuoteOutcome = { ok: true; q: PoolQuote } | { ok: false; fail: PoolQuoteFail };

// ---------- 統計（/api/budget・/api/health 用。URL・キーは含めない） ----------
type Stats = { computes: number; ok: number; unavailable: number; rpcCalls: number; rpcBytes: number; failed: Record<string, number>; busy: number };
const g = globalThis as unknown as {
  __pqStats?: Stats;
  __pqStatic?: Map<string, { at: number; info: StaticInfo | null; fail: PoolQuoteFail | null }>;
  __pqCache?: Map<string, { at: number; depth: boolean; out: PoolQuoteOutcome }>;
  __pqStarts?: Map<string, number[]>;
  __pqInflight?: Map<string, Promise<PoolQuoteOutcome>>;
  __pqQueue?: Map<string, Queued>;
  __pqRunning?: boolean;
  __pqFailures?: Map<string, { at: number; final: boolean }>;
  __pqGen?: number;
};
const stats = (): Stats => (g.__pqStats ??= { computes: 0, ok: 0, unavailable: 0, rpcCalls: 0, rpcBytes: 0, failed: {}, busy: 0 });
export const poolQuoteStats = (): Stats => stats();
/** /api/health・/api/budget 用: Pool quote の計算・RPC の回数（この起動から）、失敗の種別、上限。URL・キーは含めない */
export const poolQuoteSummary = () => ({ ...stats(), limits: GLOBAL_LIMITS.poolQuoteRpc, queued: queue().size });
const staticCache = () => (g.__pqStatic ??= new Map());
const cache = () => (g.__pqCache ??= new Map());
const lastStarts = () => (g.__pqStarts ??= new Map());
const inflight = () => (g.__pqInflight ??= new Map());
const queue = () => (g.__pqQueue ??= new Map());
const failures = () => (g.__pqFailures ??= new Map());

/** テスト用 */
export function resetPoolQuotes() {
  g.__pqGen = (g.__pqGen ?? 0) + 1;
  g.__pqStats = undefined;
  staticCache().clear();
  cache().clear();
  lastStarts().clear();
  inflight().clear();
  queue().clear();
  failures().clear();
  g.__pqRunning = false;
}

const sha = (b: Uint8Array) => new Uint8Array(createHash("sha256").update(b).digest());
const failKind = (e: unknown): string => {
  const m = (e as Error)?.message ?? "";
  const h = /Solana RPC (\d{3})/.exec(m);
  if (h) return `http ${h[1]}`;
  if (/unreachable/.test(m)) return "network";
  return "rpc error";
};

type Acc = { owner: string; data: Uint8Array } | null;
type Raw = { context?: { slot?: number }; value: ({ owner?: string; data?: [string, string] } | null)[] };
/** getMultipleAccounts（base64）。1 回 = 全体の上限（poolQuoteRpc）の 1 件。超えたら Busy */
async function read(addresses: string[]): Promise<{ slot: number; accounts: Acc[] }> {
  takeGlobal("poolQuoteRpc");
  const s = stats();
  s.rpcCalls++;
  let r: Raw;
  try {
    r = await rpc<Raw>("getMultipleAccounts", [addresses, { encoding: "base64" }]);
  } catch (e) {
    const k = failKind(e);
    s.failed[k] = (s.failed[k] ?? 0) + 1;
    throw e;
  }
  const accounts = r.value.map((a) => (a?.data?.[0] !== undefined ? { owner: a.owner ?? "", data: new Uint8Array(Buffer.from(a.data[0], "base64")) } : null));
  s.rpcBytes += accounts.reduce((n, a) => n + (a?.data.length ?? 0), 0);
  return { slot: r.context?.slot ?? 0, accounts };
}

type StaticInfo = { feeRate: number; stockIsToken0: boolean; stockDec: number; quoteDec: number };
const MAX_ROUNDS = 4;
/** 一覧の計算で読む tick 配列: 現在の配列の前後それぞれ。$1,000 の売買はほぼ 1〜2 本で足りる */
const ARRAYS_QUICK = 3;
/** 詳細（深さを出す）で読む tick 配列: 前後それぞれ。±10% の動きは、tick 間隔 10 のプールで 8 本ほど */
const ARRAYS_DEPTH = 8;
/** 深さの計算に渡す入力の上限（生の数量）。限界の価格に着くまでは使い切れない大きさ */
const HUGE = 1n << 62n;

const fail = (kind: PoolQuoteFail["kind"], why: string): PoolQuoteOutcome => ({ ok: false, fail: { kind, why } });

/** 1 回の計算（キャッシュ・順番待ちは外側）。tick 配列が足りなければ読み足す（最大 MAX_ROUNDS 回の読み取り） */
export async function computePoolQuote(t: PoolQuoteTarget, wantDepth: boolean): Promise<PoolQuoteOutcome> {
  const s = stats();
  s.computes++;
  let rpcCalls = 0;
  const seen = new Set<string>();
  const readAll = async (addrs: string[]) => {
    rpcCalls++;
    const r = await read(addrs);
    addrs.forEach((a) => seen.add(a));
    return r;
  };
  try {
    const st = staticCache().get(t.pool);
    if (st && Date.now() - st.at < POOL_STATIC_TTL_MS && st.fail) return fail(st.fail.kind, st.fail.why);
    const extAddr = bitmapExtensionAddress(t.pool, sha);
    const prev = (lastStarts().get(t.pool) ?? []).slice(0, 24);
    const arrays = new Map<number, TickArray | null>();
    const addrOf = (start: number) => tickArrayAddress(t.pool, start, sha);

    // 読み取り 1: プール・ビットマップ拡張（と、前回使った tick 配列）
    const r0 = await readAll([t.pool, extAddr, ...prev.map(addrOf)]);
    let slot = r0.slot;
    const poolAcc = r0.accounts[0];
    if (!poolAcc) return fail("failed", "pool account not found");
    if (poolAcc.owner !== CLMM_PROGRAM) {
      const f: PoolQuoteFail = { kind: "unsupported-dex", why: "not a Raydium CLMM pool" };
      staticCache().set(t.pool, { at: Date.now(), info: null, fail: f });
      return { ok: false, fail: f };
    }
    let pool: PoolParsed = parsePool(poolAcc.data, b58encode);
    let ext: BitmapExtension | null = r0.accounts[1] ? parseBitmapExtension(r0.accounts[1].data, b58encode) : null;
    const parseArrays = (starts: number[], accs: Acc[]) =>
      starts.forEach((start, i) => {
        const a = accs[i];
        arrays.set(start, a ? parseTickArray(a.data, pool.tickSpacing, b58encode) : null);
      });
    parseArrays(prev, r0.accounts.slice(2));

    // 読み取り 2: 初回だけ AmmConfig と mint 2 つ（手数料・Token-2022 の TransferFeeConfig の確認）。ビットマップが「初期化済み」と言う tick 配列のうち、まだ無いもの
    const n = wantDepth ? ARRAYS_DEPTH : ARRAYS_QUICK;
    const planned = plannedArrayStarts(pool, ext, n).filter((x) => !arrays.has(x));
    let info = st?.info && Date.now() - st.at < POOL_STATIC_TTL_MS ? st.info : null;
    if (planned.length > 0 || !info) {
      const addrs: string[] = info ? [] : [pool.ammConfig, pool.mint0, pool.mint1];
      const r1 = await readAll([...addrs, ...planned.map(addrOf)]);
      if (!info) {
        const [cfg, m0, m1] = r1.accounts;
        if (!cfg || !m0 || !m1) return fail("failed", "pool config or mint not found");
        const e0 = mintExtensionTypes(m0.data);
        const e1 = mintExtensionTypes(m1.data);
        if (e0.includes(EXT_TRANSFER_FEE_CONFIG) || e1.includes(EXT_TRANSFER_FEE_CONFIG)) {
          const f: PoolQuoteFail = { kind: "unsupported-token", why: "a mint has a Token-2022 transfer fee" };
          staticCache().set(t.pool, { at: Date.now(), info: null, fail: f });
          return { ok: false, fail: f };
        }
        const stockIsToken0 = pool.mint0 === t.mint;
        if (!stockIsToken0 && pool.mint1 !== t.mint) return fail("failed", "pool does not hold this token");
        const quoteMint = stockIsToken0 ? pool.mint1 : pool.mint0;
        const stockDec = stockIsToken0 ? pool.dec0 : pool.dec1;
        const quoteDec = stockIsToken0 ? pool.dec1 : pool.dec0;
        if (!STABLE_MINTS.has(quoteMint) || quoteDec !== 6) {
          const f: PoolQuoteFail = { kind: "unsupported-token", why: "the other token is not a 6-decimal stablecoin" };
          staticCache().set(t.pool, { at: Date.now(), info: null, fail: f });
          return { ok: false, fail: f };
        }
        info = { feeRate: parseAmmConfig(cfg.data).tradeFeeRate, stockIsToken0, stockDec, quoteDec };
        staticCache().set(t.pool, { at: Date.now(), info, fail: null });
        parseArrays(planned, r1.accounts.slice(3));
      } else {
        parseArrays(planned, r1.accounts);
      }
      slot = Math.max(slot, r1.slot);
    }
    if (!info) return fail("failed", "pool info unavailable");

    const sellZfo = info.stockIsToken0;
    const run = <T>(f: () => T): T => f();
    // tick 配列が足りないとき（ビットマップは初期化済みと言う）は、その配列を読み足して計算し直す
    const withArrays = async <T>(f: () => T): Promise<T> => {
      for (let round = 0; ; round++) {
        try {
          return run(f);
        } catch (e) {
          if (e instanceof Unavailable && e.needArray !== undefined && round < MAX_ROUNDS) {
            const need = e.needArray;
            const r = await readAll([addrOf(need)]);
            slot = Math.max(slot, r.slot);
            parseArrays([need], r.accounts);
            continue;
          }
          throw e;
        }
      }
    };
    const feeRate = info.feeRate;
    const sellRaw = BigInt(Math.round((QUOTE_CHECK_USD / t.poolPrice) * 10 ** info.stockDec));
    const buyRaw = BigInt(QUOTE_CHECK_USD) * 10n ** BigInt(info.quoteDec);
    const swap = (zfo: boolean, amountIn: bigint, extra: { limitSqrt?: bigint; allowPartial?: boolean } = {}) => simulateSwap({ pool, poolAddress: t.pool, feeRate, arrays, ext, zeroForOne: zfo, amountIn, ...extra });
    const sell = await withArrays(() => swap(sellZfo, sellRaw));
    const buy = await withArrays(() => swap(!sellZfo, buyRaw));
    if (!sell.complete || !buy.complete) return fail("failed", "swap not completed");
    const sellPerShare = summarizeSell(QUOTE_CHECK_USD, Number(sellRaw), Number(sell.amountOut), info.stockDec, t.multiplier, null).pricePerShare;
    const buyPerShare = summarizeBuy(QUOTE_CHECK_USD, Number(buy.amountOut), info.stockDec, t.multiplier, null).pricePerShare;
    if (!(sellPerShare > 0) || !(buyPerShare > 0) || !Number.isFinite(sellPerShare) || !Number.isFinite(buyPerShare)) return fail("failed", "quote is not a number");

    const q: PoolQuote = {
      sellPerShare,
      buyPerShare,
      midPerShare: (sellPerShare + buyPerShare) / 2,
      feeRate: feeRate / 1e6,
      ticksCrossed: { sell: sell.ticksCrossed, buy: buy.ticksCrossed },
      accountsRead: seen.size,
      rpcCalls,
      slot,
    };
    if (wantDepth) {
      const d = depthTable(pool, info, (zfo, limit) => swap(zfo, HUGE, { limitSqrt: limit, allowPartial: true }));
      q.depth = d.rows;
      q.within1pct = d.within1pct;
    } else {
      // 一覧の深さの列のため: すでに読んだ口座だけで ±1% の深さが決まるときだけ、一緒にキャッシュへ入れる（RPC は足さない。読んでいない配列に届くなら入れない）
      try {
        const d = depthTable(pool, info, (zfo, limit) => swap(zfo, HUGE, { limitSqrt: limit, allowPartial: true }));
        if (!d.within1pct.atLeast) q.within1pct = d.within1pct;
      } catch {
        /* 深さは任意。計算できなければ入れない */
      }
    }
    lastStarts().set(t.pool, [...arrays.keys()].filter((k) => arrays.get(k)));
    s.ok++;
    return { ok: true, q };
  } catch (e) {
    if (e instanceof Busy) {
      s.busy++;
      return fail("failed", "busy");
    }
    s.unavailable++;
    if (e instanceof Unavailable || e instanceof Insufficient) return fail("failed", e.message);
    return fail("failed", redact((e as Error).message));
  }
}

/** ±1%・±5%・±10% 動かすのに要る額。価格が x% 動く = sqrtPrice が √(1±x) 倍（株が token1 のときは逆数） */
function depthTable(pool: PoolParsed, info: StaticInfo, sim: (zfo: boolean, limit: bigint) => ReturnType<typeof simulateSwap>) {
  const p1per0 = (Number(pool.sqrtPriceX64) / 2 ** 64) ** 2;
  const stockUsd = (info.stockIsToken0 ? p1per0 : 1 / p1per0) * 10 ** (info.stockDec - info.quoteDec);
  const clamp = (x: number) => {
    let v = BigInt(Math.round(x));
    if (v <= MIN_SQRT_PRICE_X64) v = MIN_SQRT_PRICE_X64 + 1n;
    if (v >= MAX_SQRT_PRICE_X64) v = MAX_SQRT_PRICE_X64 - 1n;
    return v;
  };
  const sq = Number(pool.sqrtPriceX64);
  const side = (sellSide: boolean, pct: number): DepthSide => {
    // 株の価格を下げる = Sell、上げる = Buy
    const move = sellSide ? Math.sqrt(1 - pct / 100) : Math.sqrt(1 + pct / 100);
    const sqrtFactor = info.stockIsToken0 ? move : 1 / move;
    const zfo = sellSide === info.stockIsToken0; // 株が token0 なら Sell は zeroForOne、Buy は逆。株が token1 なら反対
    const r = sim(zfo, clamp(sq * sqrtFactor));
    const stockIn = sellSide;
    const usd = stockIn ? (Number(r.usedGross) / 10 ** info.stockDec) * stockUsd : Number(r.usedGross) / 10 ** info.quoteDec;
    // 読んでいない配列・指値注文のある tick（照合を写していない）に届いたら、そこまでの額を「more than」にする
    return { usd, atLeast: r.stop === "unread-array" || r.stop === "limit-orders", ends: r.stop === "exhausted" };
  };
  const rows: DepthRow[] = ([1, 5, 10] as const).map((pct) => ({ pct, sell: side(true, pct), buy: side(false, pct) }));
  const one = rows[0];
  const lo = one.sell.usd <= one.buy.usd ? one.sell : one.buy;
  return { rows, within1pct: { usd: lo.usd, atLeast: lo.atLeast } };
}

// ---------- キャッシュ・順番待ち ----------
export type PoolQuoteLast = { out: PoolQuoteOutcome; ageSec: number; fresh: boolean; depth: boolean };
/** 前回までの結果（60 分以内）。10 分を超えていても返す（取り直している間は前回の結果を出し続ける） */
export function lastPoolQuote(pool: string, now = Date.now(), ttl = POOL_QUOTE_TTL_MS): PoolQuoteLast | undefined {
  const c = cache().get(pool);
  if (!c) return undefined;
  const age = Math.max(0, now - c.at);
  if (age >= POOL_QUOTE_SHOW_MAX_MS) return undefined;
  const retryAfter = !c.out.ok ? POOL_QUOTE_RETRY_MS : ttl;
  return { out: c.out, ageSec: Math.floor(age / 1000), fresh: age < Math.min(ttl, retryAfter), depth: c.depth };
}
/** テスト用: 計算済みの結果をキャッシュに入れる */
export function seedPoolQuote(pool: string, out: PoolQuoteOutcome, at = Date.now(), depth = false) {
  cache().set(pool, { at, depth, out });
  if (!out.ok && out.fail.kind !== "failed") staticCache().set(pool, { at, info: null, fail: out.fail });
}
/** この DEX では計算できないと分かっている（24 時間ではなく POOL_STATIC_TTL_MS の間は取り直さない） */
export function knownUnsupported(pool: string, now = Date.now()): PoolQuoteFail | null {
  const s = staticCache().get(pool);
  return s?.fail && now - s.at < POOL_STATIC_TTL_MS ? s.fail : null;
}

/** 詳細・Check a trade: 開いたとき計算する（2 分キャッシュ。同じプールの同時の計算は 1 つにまとめる）。深さが要るときは、深さ入りの結果だけをキャッシュとして使う */
export async function getPoolQuote(t: PoolQuoteTarget, opts: { depth: boolean; ttlMs?: number; now?: number } = { depth: false }): Promise<PoolQuoteOutcome> {
  const now = opts.now ?? Date.now();
  const ttl = opts.ttlMs ?? POOL_QUOTE_DETAIL_TTL_MS;
  const unsupported = knownUnsupported(t.pool, now);
  if (unsupported) return { ok: false, fail: unsupported };
  const c = cache().get(t.pool);
  if (c && now - c.at < ttl && (c.depth || !opts.depth) && (c.out.ok || now - c.at < POOL_QUOTE_RETRY_MS)) return c.out;
  const key = `${t.pool}:${opts.depth ? "d" : "q"}`;
  const running = inflight().get(key);
  if (running) return running;
  const p = (async () => {
    const out = await computePoolQuote(t, opts.depth);
    if (!(!out.ok && out.fail.why === "busy")) cache().set(t.pool, { at: Date.now(), depth: opts.depth, out });
    return out;
  })().finally(() => inflight().delete(key));
  inflight().set(key, p);
  return p;
}

type Queued = PoolQuoteTarget & { notBefore: number };
/** 順番待ちに入れる（待たない）。10 分以内の結果がある・順番待ち中・計算中・取り直しでも取れなかった行は入れない。取り出しは流動性の大きい順 */
export function schedulePoolQuotes(targets: PoolQuoteTarget[], now = Date.now()): string[] {
  const added: string[] = [];
  for (const t of targets) {
    if (knownUnsupported(t.pool, now)) continue;
    const l = lastPoolQuote(t.pool, now);
    if (l?.fresh) continue;
    if (inflight().has(`${t.pool}:q`) || inflight().has(`${t.pool}:d`)) continue;
    const f = failures().get(t.pool);
    if (f && now - f.at >= POOL_QUOTE_RETRY_MS * 10) failures().delete(t.pool);
    else if (f?.final) continue;
    const q = queue().get(t.pool);
    if (q) {
      queue().set(t.pool, { ...t, notBefore: q.notBefore });
      continue;
    }
    queue().set(t.pool, { ...t, notBefore: 0 });
    added.push(t.pool);
  }
  if (queue().size > 0) void drain();
  return added;
}
/** 実際に試して、取り直しでも計算できなかったか（前回の結果が無い行を「unavailable」と言う根拠） */
export const poolQuoteFailedFinal = (pool: string, now = Date.now()): boolean => {
  const f = failures().get(pool);
  return !!f && f.final && now - f.at < POOL_QUOTE_RETRY_MS * 10;
};

const sleep = (ms: number) =>
  new Promise<void>((done) => {
    const h = setTimeout(done, Math.max(1, ms));
    (h as { unref?: () => void }).unref?.();
  });

async function drain(): Promise<void> {
  if (g.__pqRunning) return;
  g.__pqRunning = true;
  const mine = g.__pqGen ?? 0;
  try {
    while (mine === (g.__pqGen ?? 0) && queue().size > 0) {
      const now = Date.now();
      const ready = [...queue().values()].filter((t) => t.notBefore <= now).sort((a, b) => b.reserve - a.reserve);
      if (ready.length === 0) {
        await sleep(Math.min(...[...queue().values()].map((t) => t.notBefore)) - now);
        continue;
      }
      const t = ready[0];
      queue().delete(t.pool);
      const out = await getPoolQuote(t, { depth: false, ttlMs: 0 });
      if (mine !== (g.__pqGen ?? 0)) return;
      if (out.ok || out.fail.kind !== "failed") {
        failures().delete(t.pool);
      } else if (out.fail.why === "busy") {
        // 全体の上限: 試していない。失敗にせず少し待って列に戻す
        queue().set(t.pool, { ...t, notBefore: Date.now() + 15_000 });
      } else if (!failures().get(t.pool)) {
        const at = Date.now();
        failures().set(t.pool, { at, final: false });
        queue().set(t.pool, { ...t, notBefore: at + POOL_QUOTE_RETRY_MS });
      } else {
        failures().set(t.pool, { at: Date.now(), final: true });
      }
      await sleep(POOL_QUOTE_GAP_MS);
    }
  } finally {
    if (mine === (g.__pqGen ?? 0)) g.__pqRunning = false;
  }
}
