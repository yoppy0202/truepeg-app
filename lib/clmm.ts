// Raydium CLMM（集中流動性）の計算。プールの状態（口座の生データ）から、ある額を売り買いしたときの受取量を出す。読み取りの結果だけを使い、署名・送信はしない。
// 整数（BigInt）で、Raydium CLMM のプログラムと同じ式・同じ丸めの向きで計算する。
// 出典（raydium-io/raydium-clmm、master ブランチ。2026-12-07 に取得して読んだ。コミットの SHA は取得していない。デプロイ済みのプログラムとの差は、固定データの突き合わせ（tests/clmm.test.ts）で確かめる）:
//   programs/amm/src/libraries/tick_math.rs        get_sqrt_price_at_tick（Q64.64。各定数は原文のまま）
//   programs/amm/src/libraries/sqrt_price_math.rs  get_next_sqrt_price_from_amount_0_rounding_up（切り上げ）/ _1_rounding_down（切り下げ）
//   programs/amm/src/libraries/swap_math.rs        compute_swap（入力側の手数料: 手数料を引いた額で価格を動かし、目標に着いたら ceil(in × fee / (1e6 − fee))、着かなければ 残り − in）
//   programs/amm/src/libraries/liquidity_math.rs   get_delta_amount_0/1_unsigned（in は切り上げ、out は切り下げ）、add_delta
//   programs/amm/src/libraries/tick_array_bit_map.rs / states/tickarray_bitmap_extension.rs / states/pool.rs   tick 配列のビットマップ
//   programs/amm/src/instructions/swap.rs          swap_internal（tick をまたぐときの流動性の更新: 下げ方向は liquidity_net の符号を反転）
// 取得していないもの: get_delta_amounts_for_swap の本体（in = 入力側の delta（切り上げ）、out = 出力側の delta（切り下げ）と読んだ。標準の式）。
// 対応しないもの（出会ったら unavailable にして、値を作らない）: 動的手数料・fee_on が入力側以外・指値注文のある tick・Token-2022 の TransferFeeConfig・ビットマップの拡張が要るのに無い場合。
export const Q64 = 1n << 64n;
const U64_MAX = (1n << 64n) - 1n;
const U128_MAX = (1n << 128n) - 1n;
export const MIN_TICK = -443636;
export const MAX_TICK = 443636;
export const MIN_SQRT_PRICE_X64 = 4295048016n;
export const MAX_SQRT_PRICE_X64 = 79226673521066979257578248091n;
const FEE_DENOM = 1_000_000n;
const TICK_ARRAY_SIZE = 60;
const BITMAP_SIZE = 512;
export const CLMM_PROGRAM = "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK";

/** 計算できない理由。値を作らず、この理由を返す */
export class Unavailable extends Error {
  constructor(
    public why: string,
    /** 読み足せば続けられるとき、その tick 配列の start_tick_index */
    public needArray?: number,
  ) {
    super(why);
  }
}
/** 指値注文のある tick をまたぐ計算は、公式の照合（match_limit_order）を写していないので、値を作らず unavailable にする */
export const LIMIT_ORDERS = "limit orders on a crossed tick";
/** この方向には、流動性が足りない（実際の取引なら失敗する） */
export class Insufficient extends Error {}
class Overflow extends Error {}

// ---------- 整数の演算 ----------
const mulDivFloor = (a: bigint, b: bigint, d: bigint) => (a * b) / d;
const mulDivCeil = (a: bigint, b: bigint, d: bigint) => (a * b + d - 1n) / d;
const trunc = Math.trunc;

const SQRT_FACTORS: [number, bigint][] = [
  [0x2, 0xfff97272373d4000n], [0x4, 0xfff2e50f5f657000n], [0x8, 0xffe5caca7e10f000n], [0x10, 0xffcb9843d60f7000n],
  [0x20, 0xff973b41fa98e800n], [0x40, 0xff2ea16466c9b000n], [0x80, 0xfe5dee046a9a3800n], [0x100, 0xfcbe86c7900bb000n],
  [0x200, 0xf987a7253ac65800n], [0x400, 0xf3392b0822bb6000n], [0x800, 0xe7159475a2caf000n], [0x1000, 0xd097f3bdfd2f2000n],
  [0x2000, 0xa9f746462d9f8000n], [0x4000, 0x70d869a156f31c00n], [0x8000, 0x31be135f97ed3200n], [0x10000, 0x9aa508b5b85a500n],
  [0x20000, 0x5d6af8dedc582cn], [0x40000, 0x2216e584f5fan],
];
/** 1.0001^(tick/2) を Q64.64 で（tick_math.rs get_sqrt_price_at_tick） */
export function sqrtAtTick(tick: number): bigint {
  if (tick < MIN_TICK || tick > MAX_TICK) throw new Unavailable("tick out of range");
  const abs = Math.abs(tick);
  let ratio = abs & 0x1 ? 0xfffcb933bd6fb800n : 1n << 64n;
  for (const [bit, f] of SQRT_FACTORS) if (abs & bit) ratio = (ratio * f) >> 64n;
  if (tick > 0) ratio = U128_MAX / ratio;
  return ratio;
}

/** liquidity_math.rs get_delta_amount_0_unsigned */
export function deltaAmount0(a: bigint, b: bigint, liquidity: bigint, roundUp: boolean): bigint {
  if (a > b) [a, b] = [b, a];
  if (a === 0n) throw new Unavailable("zero sqrt price");
  const n1 = liquidity << 64n;
  const r = roundUp ? mulDivCeil(n1, b - a, a * b) : mulDivFloor(n1, b - a, a * b);
  if (r > U64_MAX) throw new Overflow();
  return r;
}
/** liquidity_math.rs get_delta_amount_1_unsigned */
export function deltaAmount1(a: bigint, b: bigint, liquidity: bigint, roundUp: boolean): bigint {
  if (a > b) [a, b] = [b, a];
  const r = roundUp ? mulDivCeil(liquidity, b - a, Q64) : mulDivFloor(liquidity, b - a, Q64);
  if (r > U64_MAX) throw new Overflow();
  return r;
}
function deltaAmountsForSwap(target: bigint, current: bigint, liquidity: bigint, zeroForOne: boolean): [bigint, bigint] {
  return zeroForOne
    ? [deltaAmount0(target, current, liquidity, true), deltaAmount1(target, current, liquidity, false)]
    : [deltaAmount1(target, current, liquidity, true), deltaAmount0(target, current, liquidity, false)];
}
/** sqrt_price_math.rs get_next_sqrt_price_from_input（入力額は手数料を引いたあと） */
function nextSqrtFromInput(sqrt: bigint, liquidity: bigint, amount: bigint, zeroForOne: boolean): bigint {
  if (amount === 0n) return sqrt;
  if (liquidity === 0n) throw new Unavailable("zero liquidity");
  if (zeroForOne) {
    const n1 = liquidity << 64n;
    return mulDivCeil(n1, sqrt, n1 + amount * sqrt); // 切り上げ
  }
  return sqrt + (amount << 64n) / liquidity; // 切り下げ
}

export type Step = { sqrtNext: bigint; amountIn: bigint; amountOut: bigint; fee: bigint };
/** swap_math.rs compute_swap（入力額を指定・手数料は入力側） */
export function computeSwapExactIn(current: bigint, target: bigint, liquidity: bigint, remaining: bigint, feeRate: bigint, zeroForOne: boolean): Step {
  const forPrice = mulDivFloor(remaining, FEE_DENOM - feeRate, FEE_DENOM);
  let reached: [bigint, bigint] | null = null;
  try {
    const [inT, outT] = deltaAmountsForSwap(target, current, liquidity, zeroForOne);
    if (forPrice >= inT) reached = [inT, outT];
  } catch (e) {
    if (!(e instanceof Overflow)) throw e;
  }
  let sqrtNext: bigint, amountIn: bigint, amountOut: bigint;
  if (reached) {
    sqrtNext = target;
    [amountIn, amountOut] = reached;
  } else {
    sqrtNext = nextSqrtFromInput(current, liquidity, forPrice, zeroForOne);
    [amountIn, amountOut] = deltaAmountsForSwap(sqrtNext, current, liquidity, zeroForOne);
  }
  const fee = sqrtNext !== target ? remaining - amountIn : mulDivCeil(amountIn, feeRate, FEE_DENOM - feeRate);
  return { sqrtNext, amountIn, amountOut, fee };
}

// ---------- ビットマップ ----------
const MASK1024 = (1n << 1024n) - 1n;
const MASK512 = (1n << 512n) - 1n;
const bitLength = (x: bigint) => (x === 0n ? 0 : x.toString(2).length);
const trailingZeros = (x: bigint) => {
  let n = 0;
  while (((x >> BigInt(n)) & 1n) === 0n) n++;
  return n;
};
export const tickCount = (spacing: number) => TICK_ARRAY_SIZE * spacing;
export function arrayStartIndex(tick: number, spacing: number): number {
  const n = tickCount(spacing);
  let start = trunc(tick / n);
  if (tick < 0 && tick % n !== 0) start -= 1;
  return start * n;
}
const maxTickInBitmap = (spacing: number) => spacing * TICK_ARRAY_SIZE * BITMAP_SIZE;

/** pool.tick_array_bitmap（u64 × 16）を 1024 ビットの整数に */
export function bitmapFromWords(words: bigint[]): bigint {
  return words.reduce((acc, w, i) => acc | (w << BigInt(64 * i)), 0n);
}

/** 既定のビットマップが表せる tick 配列の start_tick_index の範囲 [min, max)（pool.rs tick_array_start_index_range） */
function startIndexRange(spacing: number): [number, number] {
  let max = maxTickInBitmap(spacing);
  let min = -max;
  if (max > MAX_TICK) max = arrayStartIndex(MAX_TICK, spacing) + tickCount(spacing);
  if (min < MIN_TICK) min = arrayStartIndex(MIN_TICK, spacing);
  return [min, max];
}
const overflowsDefault = (tick: number, spacing: number) => {
  const s = arrayStartIndex(tick, spacing);
  const [min, max] = startIndexRange(spacing);
  return s >= max || s < min;
};

/** tick_array_bit_map.rs check_current_tick_array_is_initialized */
function checkCurrentInitialized(bm: bigint, tick: number, spacing: number): [boolean, number] {
  const mult = spacing * TICK_ARRAY_SIZE;
  let compressed = trunc(tick / mult) + 512;
  if (tick < 0 && tick % mult !== 0) compressed -= 1;
  const bitPos = Math.abs(compressed);
  return [((bm >> BigInt(bitPos)) & 1n) === 1n, (compressed - 512) * mult];
}
/** tick_array_bit_map.rs next_initialized_tick_array_start_index（既定のビットマップだけ） */
function nextInitializedDefault(bm: bigint, last: number, spacing: number, zeroForOne: boolean): [boolean, number] {
  const boundary = maxTickInBitmap(spacing);
  const next = zeroForOne ? last - tickCount(spacing) : last + tickCount(spacing);
  if (next < -boundary || next >= boundary) return [false, last];
  const mult = spacing * TICK_ARRAY_SIZE;
  let compressed = trunc(next / mult) + 512;
  if (next < 0 && next % mult !== 0) compressed -= 1;
  const bitPos = Math.abs(compressed);
  if (zeroForOne) {
    const shifted = (bm << BigInt(1024 - bitPos - 1)) & MASK1024;
    if (shifted === 0n) return [false, -boundary];
    const lz = 1024 - bitLength(shifted);
    return [true, (bitPos - lz - 512) * mult];
  }
  const shifted = bm >> BigInt(bitPos);
  if (shifted === 0n) return [false, boundary - tickCount(spacing)];
  return [true, (bitPos + trailingZeros(shifted) - 512) * mult];
}

/** TickArrayBitmapExtension（口座: 8 + 32 + 64×14×2 バイト）。positive / negative とも u64×8 の 14 個 */
export type BitmapExtension = { poolId: string; positive: bigint[]; negative: bigint[] };
export function parseBitmapExtension(d: Uint8Array, b58: (b: Uint8Array) => string): BitmapExtension {
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const read = (off: number) => {
    const out: bigint[] = [];
    for (let i = 0; i < 14; i++) {
      let v = 0n;
      for (let w = 0; w < 8; w++) v |= dv.getBigUint64(off + (i * 8 + w) * 8, true) << BigInt(64 * w);
      out.push(v);
    }
    return out;
  };
  return { poolId: b58(d.subarray(8, 40)), positive: read(40), negative: read(40 + 14 * 64) };
}
const offsetInBitmap = (start: number, spacing: number) => {
  const m = Math.abs(start) % maxTickInBitmap(spacing);
  let off = trunc(m / tickCount(spacing));
  if (start < 0 && m !== 0) off = BITMAP_SIZE - off;
  return off;
};
function extBitmap(ext: BitmapExtension, tickIndex: number, spacing: number): bigint {
  const tib = maxTickInBitmap(spacing);
  if (tickIndex >= -tib && tickIndex < tib) throw new Unavailable("tick array is inside the default bitmap range");
  let offset = Math.trunc(Math.abs(tickIndex) / tib) - 1;
  if (tickIndex < 0 && Math.abs(tickIndex) % tib === 0) offset -= 1;
  const v = (tickIndex < 0 ? ext.negative : ext.positive)[offset];
  if (v === undefined) throw new Unavailable("bitmap extension index out of range");
  return v;
}
function extIsInitialized(ext: BitmapExtension, start: number, spacing: number): boolean {
  return ((extBitmap(ext, start, spacing) >> BigInt(offsetInBitmap(start, spacing))) & 1n) === 1n;
}
function bitmapBoundary(start: number, spacing: number): [number, number] {
  const tib = maxTickInBitmap(spacing);
  let m = Math.trunc(Math.abs(start) / tib);
  if (start < 0 && Math.abs(start) % tib !== 0) m += 1;
  const minValue = tib * m;
  return start < 0 ? [-minValue, -minValue + tib] : [minValue, minValue + tib];
}
/** tickarray_bitmap_extension.rs next_initialized_tick_array_from_one_bitmap */
function nextInitializedFromExt(ext: BitmapExtension, last: number, spacing: number, zeroForOne: boolean): [boolean, number] {
  const mult = tickCount(spacing);
  const next = zeroForOne ? last - mult : last + mult;
  if (next < arrayStartIndex(MIN_TICK, spacing) || next > arrayStartIndex(MAX_TICK, spacing)) return [false, next];
  const bm = extBitmap(ext, next, spacing);
  const [bmin, bmax] = bitmapBoundary(next, spacing);
  const off = offsetInBitmap(next, spacing);
  if (zeroForOne) {
    const shifted = (bm << BigInt(BITMAP_SIZE - 1 - off)) & MASK512;
    if (shifted === 0n) return [false, bmin];
    return [true, next - (512 - bitLength(shifted)) * mult];
  }
  const shifted = bm >> BigInt(off);
  if (shifted === 0n) return [false, bmax - mult];
  return [true, next + trailingZeros(shifted) * mult];
}

export type PoolParsed = {
  ammConfig: string;
  mint0: string;
  mint1: string;
  dec0: number;
  dec1: number;
  tickSpacing: number;
  liquidity: bigint;
  sqrtPriceX64: bigint;
  tickCurrent: number;
  status: number;
  feeOn: number;
  bitmap: bigint;
};
/** PoolState の口座（Anchor。先頭 8 バイトは識別子）。オフセットは固定データと突き合わせて確認している */
export function parsePool(d: Uint8Array, b58: (b: Uint8Array) => string): PoolParsed {
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const u128 = (o: number) => dv.getBigUint64(o, true) | (dv.getBigUint64(o + 8, true) << 64n);
  const words: bigint[] = [];
  for (let i = 0; i < 16; i++) words.push(dv.getBigUint64(904 + i * 8, true));
  return {
    ammConfig: b58(d.subarray(9, 41)),
    mint0: b58(d.subarray(73, 105)),
    mint1: b58(d.subarray(105, 137)),
    dec0: d[233],
    dec1: d[234],
    tickSpacing: dv.getUint16(235, true),
    liquidity: u128(237),
    sqrtPriceX64: u128(253),
    tickCurrent: dv.getInt32(269, true),
    status: d[389],
    feeOn: d[390],
    bitmap: bitmapFromWords(words),
  };
}
/** AmmConfig の口座。trade_fee_rate は 1e6 を分母とする */
export function parseAmmConfig(d: Uint8Array): { tradeFeeRate: number; tickSpacing: number } {
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
  return { tradeFeeRate: dv.getUint32(47, true), tickSpacing: dv.getUint16(51, true) };
}

export type TickState = { tick: number; net: bigint; gross: bigint; hasOrders: boolean };
export type TickArray = { poolId: string; start: number; ticks: TickState[] };
/** TickArrayState の口座。ticks は 60 個、1 つ 168 バイト（44 バイト目から） */
export function parseTickArray(d: Uint8Array, spacing: number, b58: (b: Uint8Array) => string): TickArray {
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const start = dv.getInt32(40, true);
  const ticks: TickState[] = [];
  for (let i = 0; i < TICK_ARRAY_SIZE; i++) {
    const o = 44 + i * 168;
    const lo = dv.getBigUint64(o + 4, true);
    const hi = dv.getBigInt64(o + 12, true);
    const gross = dv.getBigUint64(o + 20, true) | (dv.getBigUint64(o + 28, true) << 64n);
    // 指値注文の欄（order_phase 116、orders_amount 124、part_filled_orders_remaining 132）。古い版では 0 の余白
    const orders = dv.getBigUint64(o + 124, true) !== 0n || dv.getBigUint64(o + 132, true) !== 0n;
    ticks.push({ tick: start + i * spacing, net: (hi << 64n) | lo, gross, hasOrders: orders });
  }
  return { poolId: b58(d.subarray(8, 40)), start, ticks };
}
const isInit = (t: TickState) => t.gross !== 0n || t.hasOrders;

export type Mint2022Info = { extensions: number[] };
/** Token-2022 の mint の拡張の種類（TLV）。82 バイト（拡張なし）なら空 */
export function mintExtensionTypes(d: Uint8Array): number[] {
  if (d.length <= 165) return [];
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const out: number[] = [];
  let o = 166;
  while (o + 4 <= d.length) {
    const t = dv.getUint16(o, true);
    const l = dv.getUint16(o + 2, true);
    if (t === 0 && l === 0) break;
    out.push(t);
    o += 4 + l;
  }
  return out;
}
export const EXT_TRANSFER_FEE_CONFIG = 1;

export type SwapInput = {
  pool: PoolParsed;
  poolAddress: string;
  feeRate: number;
  /** 読んだ tick 配列。キーが有って値が null = 口座が無い。キーが無い = まだ読んでいない */
  arrays: Map<number, TickArray | null>;
  ext: BitmapExtension | null;
  zeroForOne: boolean;
  amountIn: bigint;
  /** 価格の限界（sqrtPriceX64）。無ければ最小・最大 */
  limitSqrt?: bigint;
  /** 深さの計算用: 配列が足りない・流動性が尽きたとき、投げずに途中までの結果を返す */
  allowPartial?: boolean;
};
export type SwapResult = {
  amountIn: bigint;
  amountOut: bigint;
  /** 入力のうち手数料の合計 */
  feeAmount: bigint;
  /** 使った入力（手数料込み）= amountIn − 残り */
  usedGross: bigint;
  ticksCrossed: number;
  arraysTouched: number[];
  endSqrt: bigint;
  /** 入力を使い切った、または限界の価格に着いた */
  complete: boolean;
  /** allowPartial のときだけ: exhausted = その方向の流動性が尽きた（ビットマップで確かめた）、unread-array = ビットマップは初期化済みと言うが、まだ読んでいない配列に届いた */
  stop?: "exhausted" | "unread-array" | "limit-orders";
  missingArray?: number;
};

function poolNextStart(pool: PoolParsed, ext: BitmapExtension | null, last: number, zeroForOne: boolean): number | null {
  let lastStart = arrayStartIndex(last, pool.tickSpacing);
  for (let guard = 0; guard < 64; guard++) {
    const [found, start] = nextInitializedDefault(pool.bitmap, lastStart, pool.tickSpacing, zeroForOne);
    if (found) return start;
    if (pool.tickSpacing >= 15) return null;
    lastStart = start;
    if (!ext) throw new Unavailable("bitmap extension missing");
    const [f2, s2] = nextInitializedFromExt(ext, lastStart, pool.tickSpacing, zeroForOne);
    if (f2) return s2;
    lastStart = s2;
    if (lastStart < MIN_TICK || lastStart > MAX_TICK) return null;
  }
  throw new Unavailable("bitmap search did not end");
}

/** swap.rs swap_internal の入力額指定・入力側手数料・静的手数料の場合。tick 配列が足りなければ Unavailable(needArray) を投げる */
export function simulateSwap(input: SwapInput): SwapResult {
  const { pool, feeRate, arrays, ext, zeroForOne } = input;
  const spacing = pool.tickSpacing;
  if (input.amountIn <= 0n) throw new Unavailable("zero amount");
  if ((pool.status & 0b10000) !== 0) throw new Unavailable("pool swap disabled");
  if (pool.feeOn !== 0) throw new Unavailable("fee is not on the input token");
  const limit = input.limitSqrt ?? (zeroForOne ? MIN_SQRT_PRICE_X64 + 1n : MAX_SQRT_PRICE_X64 - 1n);
  if (zeroForOne ? !(limit < pool.sqrtPriceX64) : !(limit > pool.sqrtPriceX64)) throw new Unavailable("price limit on the wrong side");
  const getArray = (start: number): TickArray => {
    if (!arrays.has(start)) throw new Unavailable("tick array not read", start);
    const a = arrays.get(start);
    if (!a) throw new Unavailable("tick array account missing although the bitmap says initialized");
    if (a.poolId !== input.poolAddress || a.start !== start) throw new Unavailable("tick array does not belong to the pool");
    return a;
  };

  // 最初の tick 配列
  let firstContains: boolean;
  let curStart: number;
  {
    let init: boolean;
    let start: number;
    if (overflowsDefault(pool.tickCurrent, spacing)) {
      if (!ext) throw new Unavailable("bitmap extension missing");
      start = arrayStartIndex(pool.tickCurrent, spacing);
      init = extIsInitialized(ext, start, spacing);
    } else {
      [init, start] = checkCurrentInitialized(pool.bitmap, pool.tickCurrent, spacing);
    }
    if (init) {
      firstContains = true;
      curStart = start;
    } else {
      const n = poolNextStart(pool, ext, arrayStartIndex(pool.tickCurrent, spacing), zeroForOne);
      if (n === null) throw new Insufficient("no initialized tick array in this direction");
      firstContains = false;
      curStart = n;
    }
  }
  const touched: number[] = [curStart];
  let remaining = input.amountIn;
  let sqrt = pool.sqrtPriceX64;
  let liquidity = pool.liquidity;
  let tick = pool.tickCurrent;
  let out = 0n;
  let fees = 0n;
  let crossed = 0;
  let stop: SwapResult["stop"];
  let missingArray: number | undefined;
  const feeRateB = BigInt(feeRate);
  try {
  let cur = getArray(curStart);
  for (let guard = 0; remaining !== 0n && sqrt !== limit; guard++) {
    if (guard > 5000) throw new Unavailable("too many steps");
    // 次の初期化済みの tick
    let next: TickState | undefined;
    if (arrayStartIndex(tick, spacing) === cur.start) {
      const off = trunc((tick - cur.start) / spacing);
      if (zeroForOne) {
        for (let i = off; i >= 0; i--) if (isInit(cur.ticks[i])) { next = cur.ticks[i]; break; }
      } else {
        for (let i = off + 1; i < TICK_ARRAY_SIZE; i++) if (isInit(cur.ticks[i])) { next = cur.ticks[i]; break; }
      }
    }
    if (!next) {
      if (!firstContains) {
        firstContains = true;
      } else {
        const ns = poolNextStart(pool, ext, curStart, zeroForOne);
        if (ns === null) throw new Insufficient("liquidity runs out in this direction");
        curStart = ns;
        cur = getArray(ns);
        touched.push(ns);
      }
      const list = zeroForOne ? [...cur.ticks].reverse() : cur.ticks;
      next = list.find(isInit);
      if (!next) throw new Unavailable("tick array has no initialized tick");
    }
    const tickSqrt = sqrtAtTick(next.tick);
    const target = zeroForOne ? (tickSqrt > limit ? tickSqrt : limit) : tickSqrt < limit ? tickSqrt : limit;
    let sqrtNext = target;
    if (sqrt !== target) {
      const step = computeSwapExactIn(sqrt, target, liquidity, remaining, feeRateB, zeroForOne);
      remaining -= step.amountIn + step.fee;
      out += step.amountOut;
      fees += step.fee;
      sqrtNext = step.sqrtNext;
    }
    let liquidityNext = liquidity;
    if (sqrtNext === tickSqrt) {
      if (next.hasOrders) throw new Unavailable(LIMIT_ORDERS);
      if (next.gross !== 0n) {
        const net = zeroForOne ? -next.net : next.net;
        liquidityNext = liquidity + net;
        if (liquidityNext < 0n) throw new Unavailable("negative liquidity");
      }
      tick = zeroForOne ? next.tick - 1 : next.tick;
      crossed++;
    }
    sqrt = sqrtNext;
    liquidity = liquidityNext;
  }
  } catch (e) {
    // 深さの計算（allowPartial）だけ: 読んでいない配列・流動性の終わりまでの途中結果を返す。通常の見積もりは投げる
    if (!input.allowPartial) throw e;
    if (e instanceof Insufficient) stop = "exhausted";
    else if (e instanceof Unavailable && e.why === LIMIT_ORDERS) stop = "limit-orders";
    else if (e instanceof Unavailable && e.needArray !== undefined) {
      stop = "unread-array";
      missingArray = e.needArray;
    } else throw e;
  }
  return { amountIn: input.amountIn - remaining - fees, amountOut: out, feeAmount: fees, usedGross: input.amountIn - remaining, ticksCrossed: crossed, arraysTouched: touched, endSqrt: sqrt, complete: !stop && (remaining === 0n || sqrt === limit), stop, missingArray };
}

/** 現在の tick の前後で、ビットマップが「初期化済み」と言う tick 配列の start_tick_index を、方向ごとに最大 n 本（既定のビットマップの範囲。拡張が要る所は含めない）。読む前の下見に使う */
export function plannedArrayStarts(pool: PoolParsed, ext: BitmapExtension | null, n: number): number[] {
  const set = new Set<number>();
  const here = arrayStartIndex(pool.tickCurrent, pool.tickSpacing);
  if (!overflowsDefault(pool.tickCurrent, pool.tickSpacing)) {
    const [init, start] = checkCurrentInitialized(pool.bitmap, pool.tickCurrent, pool.tickSpacing);
    if (init) set.add(start);
  } else if (ext && extIsInitialized(ext, here, pool.tickSpacing)) set.add(here);
  for (const zfo of [true, false]) {
    let last = here;
    for (let i = 0; i < n; i++) {
      let next: number | null;
      try {
        next = poolNextStart(pool, ext, last, zfo);
      } catch {
        next = null;
      }
      if (next === null) break;
      set.add(next);
      last = next;
    }
  }
  return [...set].sort((a, b) => a - b);
}

/**
 * その tick 配列（start_tick_index）が初期化済みか、ビットマップで答える。
 * 既定のビットマップの範囲外で拡張の口座が無ければ、確かめられないので Unavailable（「無い」と決めつけない）。
 */
export function isTickArrayInitialized(pool: PoolParsed, ext: BitmapExtension | null, start: number): boolean {
  if (start % tickCount(pool.tickSpacing) !== 0) throw new Unavailable("not a tick array start index");
  if (!overflowsDefault(start, pool.tickSpacing)) return checkCurrentInitialized(pool.bitmap, start, pool.tickSpacing)[0];
  if (!ext) throw new Unavailable("bitmap extension missing");
  return extIsInitialized(ext, start, pool.tickSpacing);
}

/** 現在の価格（token1 / token0。生の数量どうし）を倍精度で（表示用） */
export const priceOneOverZero = (sqrtX64: bigint) => (Number(sqrtX64) / 2 ** 64) ** 2;

// ---------- アドレス（base58・PDA） ----------
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function b58encode(buf: Uint8Array): string {
  let n = 0n;
  for (const b of buf) n = (n << 8n) | BigInt(b);
  let s = "";
  while (n > 0n) {
    s = B58[Number(n % 58n)] + s;
    n /= 58n;
  }
  for (const b of buf) {
    if (b === 0) s = "1" + s;
    else break;
  }
  return s;
}
export function b58decode(s: string): Uint8Array {
  let n = 0n;
  for (const c of s) {
    const i = B58.indexOf(c);
    if (i < 0) throw new Error("bad base58");
    n = n * 58n + BigInt(i);
  }
  const bytes: number[] = [];
  while (n > 0n) {
    bytes.unshift(Number(n & 0xffn));
    n >>= 8n;
  }
  let z = 0;
  for (const c of s) {
    if (c === "1") z++;
    else break;
  }
  return Uint8Array.from([...new Array<number>(z).fill(0), ...bytes]);
}
const FP = (1n << 255n) - 19n;
const fpow = (b: bigint, e: bigint) => {
  let r = 1n;
  b %= FP;
  while (e > 0n) {
    if (e & 1n) r = (r * b) % FP;
    b = (b * b) % FP;
    e >>= 1n;
  }
  return r;
};
const finv = (a: bigint) => fpow(((a % FP) + FP) % FP, FP - 2n);
const ED_D = (-121665n * finv(121666n)) % FP;
function onCurve(buf: Uint8Array): boolean {
  const t = Uint8Array.from(buf);
  t[31] &= 0x7f;
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(t[i]);
  if (y >= FP) return false;
  const y2 = (y * y) % FP;
  const x2 = (((y2 - 1n + FP) % FP) * finv((ED_D * y2 + 1n) % FP)) % FP;
  return x2 === 0n || fpow(x2, (FP - 1n) / 2n) === 1n;
}
/** プログラム派生アドレス（PDA）。ed25519 の曲線上に無い最初の bump（sha256 は呼び出し側から渡す） */
export function findPda(seeds: Uint8Array[], program: string, sha256: (b: Uint8Array) => Uint8Array): string {
  const prog = b58decode(program);
  const tag = new TextEncoder().encode("ProgramDerivedAddress");
  const joined = seeds.flatMap((s) => [...s]);
  for (let bump = 255; bump >= 0; bump--) {
    const h = sha256(Uint8Array.from([...joined, bump, ...prog, ...tag]));
    if (!onCurve(h)) return b58encode(h);
  }
  throw new Error("no pda");
}
const be32 = (n: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setInt32(0, n, false);
  return b;
};
const utf8 = (s: string) => new TextEncoder().encode(s);
export type Sha256 = (b: Uint8Array) => Uint8Array;
export const tickArrayAddress = (pool: string, start: number, sha: Sha256) => findPda([utf8("tick_array"), b58decode(pool), be32(start)], CLMM_PROGRAM, sha);
export const bitmapExtensionAddress = (pool: string, sha: Sha256) => findPda([utf8("pool_tick_array_bitmap_extension"), b58decode(pool)], CLMM_PROGRAM, sha);
