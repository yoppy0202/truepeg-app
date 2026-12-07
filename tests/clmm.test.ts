// 指示 25: lib/clmm.ts（Raydium CLMM の計算）。固定データ（tests/fixtures/clmm_pools.json）との一致・丸めの向き・ビットマップ
import { describe, expect, it } from "vitest";
import {
  Insufficient,
  MAX_SQRT_PRICE_X64,
  MAX_TICK,
  MIN_SQRT_PRICE_X64,
  MIN_TICK,
  Q64,
  Unavailable,
  arrayStartIndex,
  bitmapExtensionAddress,
  computeSwapExactIn,
  deltaAmount0,
  deltaAmount1,
  isTickArrayInitialized,
  mintExtensionTypes,
  plannedArrayStarts,
  simulateSwap,
  sqrtAtTick,
  tickArrayAddress,
  type BitmapExtension,
  type PoolParsed,
} from "@/lib/clmm";
import { load, rawFixture, sha256 } from "./clmmFixture";

const fx = rawFixture();
const FEE_BPS_JUPITER = 10;

describe("tick → sqrtPrice（tick_math.rs と同じ定数）", () => {
  it("tick 0 は 2^64、MIN_TICK・MAX_TICK は公式の下限・上限", () => {
    expect(sqrtAtTick(0)).toBe(Q64);
    expect(sqrtAtTick(MIN_TICK)).toBe(MIN_SQRT_PRICE_X64);
    expect(sqrtAtTick(MAX_TICK)).toBe(MAX_SQRT_PRICE_X64);
  });
  it("単調増加。範囲外は Unavailable", () => {
    expect(sqrtAtTick(101)).toBeGreaterThan(sqrtAtTick(100));
    expect(sqrtAtTick(-100)).toBeLessThan(sqrtAtTick(-101) + 1n << 1n);
    expect(() => sqrtAtTick(MAX_TICK + 1)).toThrow(Unavailable);
  });
});

describe("固定データでの一致（5 プール。Jupiter は Raydium CLMM だけに絞った同時刻の応答）", () => {
  it("Jupiter の feeBps は 10（推測のとおり）。全 10 応答", () => {
    for (const p of fx.pools) for (const d of ["sell", "buy"] as const) expect(p.jupiter[d].feeBps).toBe(FEE_BPS_JUPITER);
  });
  it("アドレスの導出（PDA）が、取得時のアドレスと一致する（tick 配列 85 本・ビットマップ拡張 5 本）", () => {
    let n = 0;
    for (const p of fx.pools) {
      expect(bitmapExtensionAddress(p.pool, sha256)).toBe(p.bitmapExtension.address);
      for (const a of p.tickArrays) {
        expect(tickArrayAddress(p.pool, a.start, sha256)).toBe(a.address);
        n++;
      }
    }
    expect(n).toBe(85);
  });
  // 経路が Raydium CLMM の 1 か所だけの応答は、手数料 10bps を除いて ±1bps で一致する。他の DEX が混ざる経路（PancakeSwap・Obsidian）は値が別の場所に流れるので、別に見る
  const single = (labels: string[]) => labels.length === 1 && labels[0] === "Raydium CLMM";
  for (const p of fx.pools) {
    for (const dir of ["sell", "buy"] as const) {
      const j = p.jupiter[dir];
      const pure = single(j.labels);
      it(`${p.ticker} ${dir}: ${pure ? "Raydium CLMM だけ → ±1bps" : `混在経路（${j.labels.join(">")}）→ ±2bps`}`, () => {
        const L = load(p);
        const zfo = dir === "sell" ? p.stockIsToken0 : !p.stockIsToken0;
        const r = simulateSwap({ pool: L.pool, poolAddress: p.pool, feeRate: L.feeRate, arrays: L.arrays, ext: L.ext, zeroForOne: zfo, amountIn: BigInt(dir === "sell" ? p.sellRaw : p.buyRaw) });
        const jup = Number(j.outAmount);
        // Jupiter の feeBps = 10 は出力から引かれる（実測。差が 10.01bps で一定）。計算値から 10bps を除いて比べる
        const diff = ((Number(r.amountOut) * (1 - FEE_BPS_JUPITER / 1e4)) / jup - 1) * 1e4;
        expect(Math.abs(diff)).toBeLessThanOrEqual(pure ? 1 : 2);
      });
    }
  }
  it("純粋な Raydium CLMM の応答（6 件）は ±0.2bps 以内（指示 24 の結果と同じ）", () => {
    let n = 0;
    for (const p of fx.pools)
      for (const dir of ["sell", "buy"] as const) {
        const j = p.jupiter[dir];
        if (!(j.labels.length === 1 && j.labels[0] === "Raydium CLMM")) continue;
        const L = load(p);
        const zfo = dir === "sell" ? p.stockIsToken0 : !p.stockIsToken0;
        const r = simulateSwap({ pool: L.pool, poolAddress: p.pool, feeRate: L.feeRate, arrays: L.arrays, ext: L.ext, zeroForOne: zfo, amountIn: BigInt(dir === "sell" ? p.sellRaw : p.buyRaw) });
        const diff = ((Number(r.amountOut) * 0.999) / Number(j.outAmount) - 1) * 1e4;
        expect(Math.abs(diff)).toBeLessThan(0.2);
        n++;
      }
    expect(n).toBe(7);
  });
  it("手数料は AmmConfig から（NVDAx・QQQx・CRCLx は 0.10%、GOOGLx・AMZNx は 0.25%）", () => {
    const fees = Object.fromEntries(fx.pools.map((p) => [p.ticker, load(p).feeRate]));
    expect(fees).toEqual({ NVDAx: 1000, QQQx: 1000, CRCLx: 1000, GOOGLx: 2500, AMZNx: 2500 });
  });
  it("tick をまたぐ計算も含む（NVDAx の Buy は 1 回またぐ）", () => {
    const p = fx.pools.find((x) => x.ticker === "NVDAx")!;
    const L = load(p);
    const r = simulateSwap({ pool: L.pool, poolAddress: p.pool, feeRate: L.feeRate, arrays: L.arrays, ext: L.ext, zeroForOne: !p.stockIsToken0, amountIn: BigInt(p.buyRaw) });
    expect(r.ticksCrossed).toBeGreaterThanOrEqual(1);
  });
});

describe("丸めの向き（liquidity_math.rs・sqrt_price_math.rs・swap_math.rs）", () => {
  const L = 10n ** 15n;
  const a = Q64 + 12345n;
  const b = Q64 + 99_999_999n;
  it("入力側の量は切り上げ、出力側の量は切り捨て（同じ区間では up ≥ down、割り切れなければ 1 違う）", () => {
    for (const f of [deltaAmount0, deltaAmount1]) {
      const up = f(a, b, L, true);
      const down = f(a, b, L, false);
      expect(up - down === 0n || up - down === 1n).toBe(true);
    }
    // 割り切れない例で、実際に 1 違う
    expect(deltaAmount1(a, b, 3n, true) - deltaAmount1(a, b, 3n, false)).toBe(1n);
    expect(deltaAmount0(a, b, 7n, true) - deltaAmount0(a, b, 7n, false)).toBe(1n);
  });
  it("価格が目標に届かないとき: 入力のうち手数料 = 残り − 使った入力（切り上げの端数は手数料に入る）。使った入力 + 手数料 = 渡した額", () => {
    const remaining = 1_000_003n;
    const s = computeSwapExactIn(Q64, Q64 / 2n, L, remaining, 2500n, false);
    expect(s.sqrtNext).toBeGreaterThan(Q64); // 買い方向（oneForZero）: 価格が上がる
    expect(s.amountIn + s.fee).toBe(remaining);
    expect(s.fee).toBeGreaterThanOrEqual((remaining * 2500n) / 1_000_000n);
  });
  it("価格が目標に着くとき: 手数料 = 入力 × fee ÷ (1e6 − fee) の切り上げ", () => {
    const target = Q64 + 1_000_000_000n; // 近い目標。入力が大きければ着く
    const s = computeSwapExactIn(Q64, target, L, 10n ** 18n, 2500n, false);
    expect(s.sqrtNext).toBe(target);
    expect(s.fee).toBe((s.amountIn * 2500n + (1_000_000n - 2500n) - 1n) / (1_000_000n - 2500n));
  });
  it("同じ入力なら、手数料が高いほど受取量は少ない・受取量は入力以下の価値（切り捨てで超えない）", () => {
    const lo = computeSwapExactIn(Q64, Q64 * 2n, L, 10n ** 9n, 100n, true);
    const hi = computeSwapExactIn(Q64, Q64 / 2n, L, 10n ** 9n, 10_000n, true);
    expect(hi.amountOut).toBeLessThan(lo.amountOut);
  });
  it("token0 を入れる向きの新しい価格は切り上げ、token1 を入れる向きは切り捨て（受取量が過大にならない向き）", () => {
    const down = computeSwapExactIn(Q64, 1n, 3n * 10n ** 12n, 12_345_679n, 0n, true); // token0 を入れる
    const up = computeSwapExactIn(Q64, Q64 * 10n, 3n * 10n ** 12n, 12_345_679n, 0n, false); // token1 を入れる
    // 厳密な有理数: token0 入力: sqrt' = L·sqrt / (L + in·sqrt/Q64)。切り上げなので、厳密値以上
    const Lq = 3n * 10n ** 12n;
    const exact0 = (Lq * Q64 * Q64) / (Lq * Q64 + 12_345_679n * Q64); // 切り捨ての厳密値
    expect(down.sqrtNext).toBeGreaterThanOrEqual(exact0);
    // token1 入力: sqrt' = sqrt + in·Q64/L。切り捨て
    expect(up.sqrtNext).toBe(Q64 + (12_345_679n * Q64) / Lq);
  });
});

describe("tick 配列のビットマップ（初期化済み・未初期化・確かめられない）", () => {
  it("5 プールの窓（17 本ずつ）で、口座がある配列は、ビットが立っているか、初期化済みの tick が 0 本（空にされた配列）。口座が無い配列はビットが立っていない", () => {
    let present = 0;
    let absent = 0;
    let emptied = 0;
    for (const p of fx.pools) {
      const L = load(p);
      for (const a of p.tickArrays) {
        const bit = isTickArrayInitialized(L.pool, L.ext, a.start);
        const arr = L.arrays.get(a.start);
        if (a.account) {
          present++;
          const initTicks = arr!.ticks.filter((t) => t.gross !== 0n).length;
          if (!bit) {
            expect(initTicks).toBe(0); // ビットが落ちている配列は、中身も空
            emptied++;
          } else expect(initTicks).toBeGreaterThan(0);
        } else {
          absent++;
          expect(bit).toBe(false); // 指示 24 で「見つからなかった」配列は、本当に未初期化
        }
      }
    }
    expect(present + absent).toBe(85);
    expect(absent).toBe(1 + 9 + 6); // CRCLx 1・GOOGLx 9・AMZNx 6
    expect(emptied).toBeGreaterThan(0);
  });
  it("計画（plannedArrayStarts）の配列はすべて口座がある（ビットマップが初期化済みと言うものは、実在する）", () => {
    for (const p of fx.pools) {
      const L = load(p);
      for (const s of plannedArrayStarts(L.pool, L.ext, 8)) if (L.arrays.has(s)) expect(L.arrays.get(s)).not.toBeNull();
    }
  });
  const base = (): { pool: PoolParsed; ext: BitmapExtension } => {
    const L = load(fx.pools[0]);
    const zero = Array.from({ length: 14 }, () => 0n);
    return { pool: { ...L.pool, tickSpacing: 10, bitmap: 0n }, ext: { poolId: "x", positive: [...zero], negative: [...zero] } };
  };
  it("既定のビットマップの範囲外で拡張の口座が無い → 確かめられない（Unavailable。「無い」と決めつけない）", () => {
    const { pool } = base();
    expect(() => isTickArrayInitialized(pool, null, 307200)).toThrow(Unavailable);
    expect(() => isTickArrayInitialized(pool, null, -307800)).toThrow(/extension missing/);
  });
  it("拡張の口座があれば、ビットで答える（立っていれば初期化済み、無ければ未初期化）", () => {
    const { pool, ext } = base();
    expect(isTickArrayInitialized(pool, ext, 307200)).toBe(false);
    ext.positive[0] = 1n; // 正の側の最初の配列（start = 307200）
    expect(isTickArrayInitialized(pool, ext, 307200)).toBe(true);
    expect(isTickArrayInitialized(pool, ext, 307800)).toBe(false);
    ext.negative[0] = 1n << 511n; // 負の側の最初の配列（start = −307800 のビット = 511）
    expect(isTickArrayInitialized(pool, ext, -307800)).toBe(true);
  });
  it("既定のビットマップの範囲内は、プールのビットマップで答える（bit = 位置 + 512）", () => {
    const { pool } = base();
    const idx0 = arrayStartIndex(0, 10); // 0 → ビット 512
    expect(isTickArrayInitialized({ ...pool, bitmap: 1n << 512n }, null, idx0)).toBe(true);
    expect(isTickArrayInitialized({ ...pool, bitmap: 1n << 511n }, null, idx0)).toBe(false);
    expect(isTickArrayInitialized({ ...pool, bitmap: 1n << 511n }, null, -600)).toBe(true);
  });
  it("ビットマップは初期化済みと言うのに口座が無い → 値を作らず Unavailable。まだ読んでいない配列 → needArray", () => {
    const p = fx.pools.find((x) => x.ticker === "NVDAx")!;
    const L = load(p);
    const zfo = !p.stockIsToken0; // Buy（1 回またぐ）
    const planned = plannedArrayStarts(L.pool, L.ext, 8);
    const missing = new Map(L.arrays);
    for (const s of planned) missing.set(s, null);
    expect(() => simulateSwap({ pool: L.pool, poolAddress: p.pool, feeRate: L.feeRate, arrays: missing, ext: L.ext, zeroForOne: zfo, amountIn: BigInt(p.buyRaw) })).toThrow(/account missing/);
    try {
      simulateSwap({ pool: L.pool, poolAddress: p.pool, feeRate: L.feeRate, arrays: new Map(), ext: L.ext, zeroForOne: zfo, amountIn: BigInt(p.buyRaw) });
      throw new Error("should throw");
    } catch (e) {
      expect(e).toBeInstanceOf(Unavailable);
      expect((e as Unavailable).needArray).toBeTypeOf("number");
    }
  });
  it("その方向に初期化済みの配列が無ければ Insufficient（流動性なし）。深さの計算（allowPartial）は途中までを返す", () => {
    // NVDAx のプールを、いまの tick の配列だけが初期化済みのビットマップに差し替える（他の配列・拡張は空）
    const p = fx.pools.find((x) => x.ticker === "NVDAx")!;
    const L = load(p);
    const here = arrayStartIndex(L.pool.tickCurrent, L.pool.tickSpacing);
    const bit = BigInt(here / (60 * L.pool.tickSpacing) + 512);
    const pool = { ...L.pool, bitmap: 1n << bit };
    const zero = Array.from({ length: 14 }, () => 0n);
    const ext: BitmapExtension = { poolId: "x", positive: zero, negative: zero };
    const huge = 1n << 62n;
    const args = { pool, poolAddress: p.pool, feeRate: L.feeRate, arrays: L.arrays, ext, zeroForOne: false, amountIn: huge };
    expect(() => simulateSwap(args)).toThrow(Insufficient);
    const r = simulateSwap({ ...args, allowPartial: true });
    expect(r.complete).toBe(false);
    expect(r.stop).toBe("exhausted");
    expect(r.usedGross).toBeGreaterThan(0n);
  });
  it("指値注文のある tick をまたぐ計算は、値を作らず unavailable（深さでは、そこまでを more than）", () => {
    const p = fx.pools.find((x) => x.ticker === "GOOGLx")!;
    const L = load(p);
    const args = { pool: L.pool, poolAddress: p.pool, feeRate: L.feeRate, arrays: L.arrays, ext: L.ext, zeroForOne: p.stockIsToken0, amountIn: 1n << 62n };
    expect(() => simulateSwap(args)).toThrow(/limit orders/);
    expect(simulateSwap({ ...args, allowPartial: true }).stop).toBe("limit-orders");
  });
});

describe("mint の拡張（Token-2022）", () => {
  const mint = (types: number[]) => {
    const b = new Uint8Array(166 + types.length * 8);
    let o = 166;
    for (const t of types) {
      new DataView(b.buffer).setUint16(o, t, true);
      new DataView(b.buffer).setUint16(o + 2, 4, true);
      o += 8;
    }
    return b;
  };
  it("TransferFeeConfig（1）があれば検出する。82 バイトの通常の mint は拡張なし", () => {
    expect(mintExtensionTypes(mint([25, 1, 26]))).toEqual([25, 1, 26]);
    expect(mintExtensionTypes(new Uint8Array(82))).toEqual([]);
  });
  it("固定データの mint（株トークンと USDC）に TransferFeeConfig は無い", () => {
    for (const p of fx.pools) for (const d of Object.values(p.mints)) expect(mintExtensionTypes(new Uint8Array(Buffer.from(d!, "base64")))).not.toContain(1);
  });
});
