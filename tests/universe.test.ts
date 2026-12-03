import { describe, expect, it } from "vitest";
import { collectLedgerMints, isGenuineXStock, pickPool, poolCandidates } from "@/lib/universe";
import { NFLX } from "./fixtures";

const FAKE = "Gzvb1111111111111111111111111111111111111111"; // BRK.Bx の偽物（Xs で始まらない）
const ledger = new Set([NFLX.mint, FAKE]);

describe("本物の判定", () => {
  it("mint が Xs で始まり、台帳にあれば本物", () => {
    expect(isGenuineXStock(NFLX.mint, ledger)).toBe(true);
  });
  it("同名の偽物（Xs で始まらない）は、台帳にあっても対象外", () => {
    expect(isGenuineXStock(FAKE, ledger)).toBe(false);
  });
  it("Xs で始まっても台帳に無ければ対象外", () => {
    expect(isGenuineXStock("XsNotInLedger111111111111111111111111111111", ledger)).toBe(false);
    expect(isGenuineXStock(null, ledger)).toBe(false);
  });
});

describe("プールの選択", () => {
  const search = [
    // 名前検索の先頭に偽物（残高が大きく価格が壊れている）が来る
    { attributes: { address: "fakepool", name: "BRK.Bx / USDC", reserve_in_usd: "4900000" }, relationships: { base_token: { data: { id: `solana_${FAKE}` } } } },
    { attributes: { address: "real1", name: "BRK.Bx / USDC", reserve_in_usd: "62000" }, relationships: { base_token: { data: { id: `solana_${NFLX.mint}` } } } },
    { attributes: { address: "thin", name: "BRK.Bx / USDC", reserve_in_usd: "5000" }, relationships: { base_token: { data: { id: `solana_${NFLX.mint}` } } } },
    { attributes: { address: "meme", name: "WARREN / BRK.Bx", reserve_in_usd: "9000000" }, relationships: { base_token: { data: { id: "solana_x" } } } },
  ];

  it("偽物と、別名のプールを外し、本物の最大残高を選ぶ", () => {
    const picked = pickPool(poolCandidates("BRK.Bx", search), ledger);
    expect(picked?.address).toBe("real1");
  });

  it("残高 $10k 未満しか無ければ null", () => {
    const only = poolCandidates("BRK.Bx", search.filter((s) => s.attributes.address === "thin"));
    expect(pickPool(only, ledger)).toBeNull();
  });

  it("台帳の実応答の形: platforms.solana だけを集める（EVM のアドレスは入れない）", () => {
    const mints = collectLedgerMints({
      tokens: [{ platforms: { solana: NFLX.mint, ethereum: "0xa6a65ac27e76cd53cb0000000000000000000000" } }],
    });
    expect([...mints]).toEqual([NFLX.mint]);
  });

  it("台帳の応答の形が違っても mint を集める（フォールバック）", () => {
    const mints = collectLedgerMints({ tokens: [{ chain: "solana", contract_address: NFLX.mint }, { x: ["short", NFLX.mint] }] });
    expect(mints.has(NFLX.mint)).toBe(true);
    expect(mints.size).toBe(1);
  });
});
