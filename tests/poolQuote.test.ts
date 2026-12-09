// 指示 25: lib/poolQuote.ts（RPC の読み取り・キャッシュ・費用の上限）。RPC は固定データで置き換える
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CLMM_PROGRAM } from "@/lib/clmm";
import { GLOBAL_LIMITS, resetGuard } from "@/lib/limits";
import { computePoolQuote, getPoolQuote, knownUnsupported, lastPoolQuote, poolQuoteStats, resetPoolQuotes, schedulePoolQuotes, seedPoolQuote, type PoolQuoteTarget } from "@/lib/poolQuote";
import { summarizeBuy, summarizeSell } from "@/lib/jupiter";
import { rawFixture, type RawFixture } from "./clmmFixture";

type Mock = { accounts: Map<string, { owner: string; data: string } | null>; calls: string[][] };
const mock: Mock = { accounts: new Map(), calls: [] };
vi.mock("@/lib/solana", async (orig) => ({
  ...(await orig<typeof import("@/lib/solana")>()),
  rpc: async (method: string, params: unknown[]) => {
    expect(method).toBe("getMultipleAccounts");
    const addrs = params[0] as string[];
    mock.calls.push(addrs);
    return {
      context: { slot: 478_000_000 },
      value: addrs.map((a) => {
        const x = mock.accounts.get(a);
        return x ? { owner: x.owner, data: [x.data, "base64"] } : null;
      }),
    };
  },
}));

const fx = rawFixture();
const pool = (t: string) => fx.pools.find((p) => p.ticker === t)!;
function install(p: RawFixture["pools"][number]) {
  mock.accounts.clear();
  mock.calls = [];
  mock.accounts.set(p.pool, p.poolAccount);
  for (const [addr, d] of Object.entries(p.mints)) mock.accounts.set(addr, { owner: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", data: d! });
  mock.accounts.set(p.config.address, { owner: CLMM_PROGRAM, data: p.config.data! });
  if (p.bitmapExtension.account) mock.accounts.set(p.bitmapExtension.address, p.bitmapExtension.account);
  for (const a of p.tickArrays) if (a.account) mock.accounts.set(a.address, a.account);
}
const target = (p: RawFixture["pools"][number]): PoolQuoteTarget => ({
  ticker: p.ticker,
  pool: p.pool,
  mint: p.mint,
  poolPrice: p.poolPriceUsed,
  decimals: 8, // 計算は pool の桁数を使う（この値は使わない）
  multiplier: { effective: p.multiplier, stored: p.multiplier, next: null, effectiveAt: 0, pending: false },
  reserve: 1_000_000,
});

beforeEach(() => {
  resetPoolQuotes();
  resetGuard();
  mock.calls = [];
});

describe("Pool quote の計算（固定データ・RPC は置き換え）", () => {
  it("初回: RPC 2 回（プール・拡張 → 設定・mint・tick 配列）。1 株あたりは、既存の倍率の計算（summarizeSell / summarizeBuy）を通した値", async () => {
    const p = pool("NVDAx");
    install(p);
    const t = target(p);
    const out = await computePoolQuote(t, false);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(mock.calls).toHaveLength(2);
    expect(out.q.feeRate).toBeCloseTo(0.001, 10);
    expect(out.q.rpcCalls).toBe(2);
    expect(out.q.accountsRead).toBeGreaterThan(5);
    // 手計算（clmm の結果から）と一致
    const { simulateSwap } = await import("@/lib/clmm");
    const { load } = await import("./clmmFixture");
    const L = load(p);
    const s = simulateSwap({ pool: L.pool, poolAddress: p.pool, feeRate: L.feeRate, arrays: L.arrays, ext: L.ext, zeroForOne: p.stockIsToken0, amountIn: BigInt(p.sellRaw) });
    const b = simulateSwap({ pool: L.pool, poolAddress: p.pool, feeRate: L.feeRate, arrays: L.arrays, ext: L.ext, zeroForOne: !p.stockIsToken0, amountIn: BigInt(p.buyRaw) });
    const sell = summarizeSell(1000, p.sellRaw, Number(s.amountOut), L.pool[p.stockIsToken0 ? "dec0" : "dec1"], t.multiplier, null).pricePerShare;
    const buy = summarizeBuy(1000, Number(b.amountOut), L.pool[p.stockIsToken0 ? "dec0" : "dec1"], t.multiplier, null).pricePerShare;
    expect(out.q.sellPerShare).toBeCloseTo(sell, 8);
    expect(out.q.buyPerShare).toBeCloseTo(buy, 8);
    expect(out.q.midPerShare).toBeCloseTo((sell + buy) / 2, 8);
    expect(out.q.ticksCrossed).toEqual({ sell: s.ticksCrossed, buy: b.ticksCrossed });
  });
  it("一覧用の計算（depth なし）: すでに読んだ口座だけで ±1% の深さが決まるなら一緒に返す。RPC は増えず、深さ入り（depth: true）の値と同じ。決まらなければ入れない", async () => {
    const p = pool("NVDAx");
    install(p);
    const quick = await computePoolQuote(target(p), false);
    expect(quick.ok).toBe(true);
    if (!quick.ok) return;
    expect(mock.calls).toHaveLength(2); // 深さのために読み足していない
    expect(quick.q.depth).toBeUndefined(); // 表（±1・5・10%）は付けない
    expect(quick.q.within1pct).toBeDefined();
    if (quick.q.within1pct) {
      expect(quick.q.within1pct.atLeast).toBe(false);
      mock.calls = [];
      const full = await computePoolQuote(target(p), true);
      if (full.ok && full.q.within1pct && !full.q.within1pct.atLeast) expect(quick.q.within1pct.usd).toBeCloseTo(full.q.within1pct.usd, 4);
    }
  });
  it("2 回目: 前回使った配列を同じ読み取りに入れて、RPC は 1 回だけ（設定・mint はキャッシュ）", async () => {
    const p = pool("NVDAx");
    install(p);
    await computePoolQuote(target(p), false);
    mock.calls = [];
    const again = await computePoolQuote(target(p), false);
    expect(again.ok).toBe(true);
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0]).toContain(p.pool);
    expect(mock.calls[0]).not.toContain(p.config.address);
  });
  it("Raydium CLMM 以外（口座の所有者が違う）→ unsupported-dex。以後は RPC を使わない", async () => {
    const p = pool("NVDAx");
    install(p);
    mock.accounts.set(p.pool, { ...p.poolAccount!, owner: "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc" });
    const out = await getPoolQuote(target(p), { depth: false });
    expect(out).toEqual({ ok: false, fail: { kind: "unsupported-dex", why: "not a Raydium CLMM pool" } });
    expect(mock.calls).toHaveLength(1);
    expect(knownUnsupported(p.pool)?.kind).toBe("unsupported-dex");
    await getPoolQuote(target(p), { depth: false, now: Date.now() + 10 * 60_000 });
    expect(mock.calls).toHaveLength(1); // 取り直さない
  });
  it("Token-2022 の TransferFeeConfig がある mint → 計算しない（unsupported-token）", async () => {
    const p = pool("NVDAx");
    install(p);
    const [m0] = Object.keys(p.mints);
    const b = new Uint8Array(166 + 8);
    new DataView(b.buffer).setUint16(166, 1, true);
    new DataView(b.buffer).setUint16(168, 4, true);
    mock.accounts.set(m0, { owner: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", data: Buffer.from(b).toString("base64") });
    const out = await computePoolQuote(target(p), false);
    expect(out).toEqual({ ok: false, fail: { kind: "unsupported-token", why: "a mint has a Token-2022 transfer fee" } });
  });
  it("相手側が USDC などのステーブルコインでなければ計算しない", async () => {
    const p = pool("NVDAx");
    install(p);
    const t = { ...target(p), mint: Object.keys(p.mints).find((m) => m !== p.mint)! }; // 株の側を USDC と取り違えた対象 → 相手側が株トークン
    const out = await computePoolQuote(t, false);
    expect(out.ok).toBe(false);
  });
  it("tick 配列が見つからない（未初期化）の方向を、流動性なしと決めつけず、ビットマップで確かめる: 窓に無いのにビットマップが立っている配列は読み足す", async () => {
    const p = pool("NVDAx");
    install(p);
    const out = await computePoolQuote(target(p), true); // 深さ（前後 8 本）
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.q.depth).toHaveLength(3);
    for (const r of out.q.depth!) for (const s of [r.sell, r.buy]) expect(s.usd).toBeGreaterThan(0);
    // ±1% < ±5% < ±10%（届かなかった側は途中までの額なので、小さい側から大きい側へ単調）
    const [d1, d5, d10] = out.q.depth!;
    expect(d5.sell.usd).toBeGreaterThanOrEqual(d1.sell.usd);
    expect(d10.buy.usd).toBeGreaterThanOrEqual(d5.buy.usd);
    expect(out.q.within1pct?.usd).toBeGreaterThan(0);
  });
});

describe("費用の上限・キャッシュ", () => {
  it("RPC は全体の上限（poolQuoteRpc: 1 分 20 回・1 日 1,500 回）を使う。超えたら計算せず busy（キャッシュしない）", async () => {
    expect(GLOBAL_LIMITS.poolQuoteRpc).toEqual({ perMin: 20, perDay: 1_500 });
    const p = pool("NVDAx");
    install(p);
    const now = Date.now();
    const { takeGlobal } = await import("@/lib/limits");
    for (let i = 0; i < GLOBAL_LIMITS.poolQuoteRpc.perMin; i++) takeGlobal("poolQuoteRpc", now);
    const out = await getPoolQuote(target(p), { depth: false, now });
    expect(out).toEqual({ ok: false, fail: { kind: "failed", why: "busy" } });
    expect(mock.calls).toHaveLength(0);
    expect(lastPoolQuote(p.pool)).toBeUndefined();
    expect(poolQuoteStats().busy).toBe(1);
  });
  it("詳細・Check a trade: 2 分キャッシュ（同じプールの 2 回目は RPC なし）。2 分を過ぎたら取り直す。深さが要るときは深さ入りの結果だけを使う", async () => {
    const p = pool("QQQx");
    install(p);
    const t0 = Date.now();
    const a = await getPoolQuote(target(p), { depth: false, now: t0 });
    expect(a.ok).toBe(true);
    const n1 = mock.calls.length;
    await getPoolQuote(target(p), { depth: false, now: t0 + 60_000 });
    expect(mock.calls.length).toBe(n1);
    await getPoolQuote(target(p), { depth: true, now: t0 + 61_000 }); // 深さ入りではない結果は使わない
    expect(mock.calls.length).toBeGreaterThan(n1);
    const n2 = mock.calls.length;
    await getPoolQuote(target(p), { depth: true, now: Date.now() + 1000 });
    expect(mock.calls.length).toBe(n2);
    await getPoolQuote(target(p), { depth: false, now: Date.now() + 3 * 60_000 });
    expect(mock.calls.length).toBeGreaterThan(n2);
  });
  it("一覧の順番待ち: 10 分以内の結果がある行・DEX が未対応と分かっている行は列に入れない。結果は 10 分で古くなり、前回の結果は経過時間つきで出し続ける", () => {
    const p = pool("NVDAx");
    const now = Date.now();
    seedPoolQuote(p.pool, { ok: true, q: { sellPerShare: 1, buyPerShare: 1, midPerShare: 1, feeRate: 0.001, ticksCrossed: { sell: 0, buy: 0 }, accountsRead: 3, rpcCalls: 1, slot: 1 } }, now - 5 * 60_000);
    expect(schedulePoolQuotes([target(p)], now)).toEqual([]);
    const l = lastPoolQuote(p.pool, now);
    expect(l?.fresh).toBe(true);
    expect(l?.ageSec).toBe(300);
    const old = lastPoolQuote(p.pool, now + 20 * 60_000);
    expect(old?.fresh).toBe(false);
    expect(old?.ageSec).toBe(25 * 60);
    expect(lastPoolQuote(p.pool, now + 70 * 60_000)).toBeUndefined(); // 60 分を超えたら使わない
    seedPoolQuote("other", { ok: false, fail: { kind: "unsupported-dex", why: "not a Raydium CLMM pool" } }, now);
    expect(schedulePoolQuotes([{ ...target(p), pool: "other" }], now)).toEqual([]);
  });
});
