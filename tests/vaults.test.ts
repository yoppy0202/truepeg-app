import { beforeEach, describe, expect, it, vi } from "vitest";
import { ONCHAIN_TTL_MS } from "@/lib/params";

const calls: { method: string; params: unknown[] }[] = [];
// プール P1・P2 は、それぞれ xStock 口座と USDC 口座を持つ。P3 は口座なし（読めない DEX）
const owners: Record<string, { pubkey: string; mint: string; raw: string }[]> = {
  P1: [{ pubkey: "V1x", mint: "X", raw: "1000000" }, { pubkey: "V1q", mint: "USDC", raw: "5000000" }],
  P2: [{ pubkey: "V2x", mint: "X", raw: "2000000" }, { pubkey: "V2q", mint: "USDC", raw: "7000000" }],
  P3: [],
};
let drift = 0; // 2 回目以降の残高の変化（読み直しの確認用）
const acct = (mint: string, raw: string) => ({ data: { parsed: { info: { mint, tokenAmount: { amount: raw, decimals: 6 } } } } });

vi.mock("@/lib/solana", () => ({
  rpc: async (method: string, params: unknown[]) => {
    calls.push({ method, params });
    if (method === "getTokenAccountsByOwner") {
      const [pool, { programId }] = params as [string, { programId: string }];
      // Token program だけに口座がある想定（Token-2022 は空）
      return { value: programId.startsWith("Tokenkeg") ? owners[pool].map((v) => ({ pubkey: v.pubkey, account: acct(v.mint, v.raw) })) : [] };
    }
    const keys = params[0] as string[];
    const all = Object.values(owners).flat();
    return { value: keys.map((k) => { const v = all.find((o) => o.pubkey === k)!; return acct(v.mint, String(Number(v.raw) + drift)); }) };
  },
}));

beforeEach(() => {
  calls.length = 0;
  drift = 0;
  const g = globalThis as Record<string, unknown>;
  delete g.__onchain;
  delete g.__vaults;
  delete g.__onchainRuns;
  delete g.__onchainCalls;
});

const POOLS = ["P1", "P2", "P3"];
const usdc = (b: { mint: string; amount: number }[] | null | undefined) => b?.find((x) => x.mint === "USDC")?.amount;

describe("ボールトを覚えて、まとめて読む", () => {
  it("初回はプールごとに調べる（2 回ずつ）。10 分後の更新は getMultipleAccounts 1 回だけ", async () => {
    const { getPoolBalances, onchainCalls } = await import("@/lib/onchain");
    const first = await getPoolBalances(POOLS, Date.now(), 10_000);
    expect(usdc(first.get("P1"))).toBe(5);
    expect(usdc(first.get("P2"))).toBe(7);
    expect(first.get("P3")).toBeNull(); // 読めない DEX
    expect(calls.filter((c) => c.method === "getTokenAccountsByOwner")).toHaveLength(6);
    expect(calls.filter((c) => c.method === "getMultipleAccounts")).toHaveLength(0);

    calls.length = 0;
    drift = 1_000_000; // USDC +1
    const later = Date.now() + ONCHAIN_TTL_MS + 1000;
    await getPoolBalances(POOLS, later, 0); // 期限切れ: 古い値を返して裏で読み直す
    for (let i = 0; i < 50 && calls.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
    await new Promise((r) => setTimeout(r, 100));
    expect(calls.map((c) => c.method)).toEqual(["getMultipleAccounts"]);
    expect(calls[0].params[0]).toEqual(["V1x", "V1q", "V2x", "V2q"]); // 読めない P3 は含めない
    const after = await getPoolBalances(POOLS, Date.now(), 0);
    expect(usdc(after.get("P1"))).toBe(6);
    expect(usdc(after.get("P2"))).toBe(8);
    expect(after.get("P3")).toBeNull();
    expect(onchainCalls()).toBe(7);
  });

  it("待たない（waitMs 0）: 初回は null のまま即座に返し、読み取り中（verifying）と分かる。読み終えたら値が入る", async () => {
    const { getPoolBalances, verifyingPools } = await import("@/lib/onchain");
    const t0 = Date.now();
    const r = await getPoolBalances(POOLS, t0, 0);
    expect(Date.now() - t0).toBeLessThan(200);
    expect(r.get("P1")).toBeNull();
    expect(verifyingPools(POOLS).has("P1")).toBe(true);
    for (let i = 0; i < 100 && verifyingPools(POOLS).size > 0; i++) await new Promise((r) => setTimeout(r, 50));
    expect(verifyingPools(POOLS).size).toBe(0);
    expect(usdc((await getPoolBalances(POOLS, Date.now(), 0)).get("P1"))).toBe(5);
  });
});
