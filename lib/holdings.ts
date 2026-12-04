// 保有の確認: ウォレットの Token-2022 口座から、対象の xStocks の残高を読む（読み取りのみ）。
//
// 倍率の二重適用に注意（2026-12-03 実測、GOTCHAS 参照）:
//   RPC の jsonParsed が返す tokenAmount.uiAmount は、すでに倍率込み（= amount ÷ 10^decimals × 有効な倍率）。
//   uiAmount にもう一度倍率を掛けると二重になる。ここでは生の amount から自分で倍率を掛け、uiAmount は使わない。
import type { SellEstimate } from "./sellEstimate";
import { takeGlobal } from "./limits";
import { rpc } from "./solana";
import type { Multiplier, Reference } from "./types";

export const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** base58 で 32 バイトに戻れるアドレスか */
export function isValidAddress(s: string): boolean {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return false;
  let n = 0n;
  for (const c of s) n = n * 58n + BigInt(B58.indexOf(c));
  let bytes = 0;
  while (n > 0n) {
    n >>= 8n;
    bytes++;
  }
  const lead = s.length - s.replace(/^1+/, "").length;
  return bytes + lead === 32;
}

/** 株数 = 生の数量 ÷ 10^decimals × 有効な倍率。amount は最小単位の整数文字列 */
export function sharesFromAmount(amountRaw: string, decimals: number, m: Multiplier): number {
  return (Number(amountRaw) / 10 ** decimals) * m.effective;
}

type TokenAccountsResult = {
  value: { account: { data: { parsed?: { info?: { mint?: string; tokenAmount?: { amount?: string; decimals?: number } } } } } }[];
};

/** 口座の一覧から、対象の mint ごとに amount（最小単位）を合計する。対象外の mint は無視 */
export function sumByMint(res: TokenAccountsResult, mints: ReadonlySet<string>): Map<string, bigint> {
  const out = new Map<string, bigint>();
  for (const v of res.value) {
    const info = v.account.data.parsed?.info;
    const mint = info?.mint;
    const amt = info?.tokenAmount?.amount;
    if (!mint || !mints.has(mint) || !amt || !/^\d+$/.test(amt)) continue;
    out.set(mint, (out.get(mint) ?? 0n) + BigInt(amt));
  }
  return out;
}

export type Holding = {
  ticker: string;
  mint: string;
  /** 生の数量（最小単位 ÷ 10^decimals） */
  rawQty: number;
  multiplier: number | null;
  /** 株数 */
  shares: number | null;
  /** 補正後の評価額 = 株数 × 1 株あたり（プール価格 ÷ 倍率） = 生の数量 × プール価格 */
  valuePool: number | null;
  /** 参照価格での評価額 = 株数 × 参照 */
  valueRef: number | null;
  /** 売り見積もり（全量、または取れた最大の段）。少額で取らなかったときは null */
  sell: SellEstimate | null;
  /** 全量が小さすぎて見積もりを取らなかった */
  tiny: boolean;
};

export function computeHolding(a: {
  ticker: string;
  mint: string;
  amountRaw: bigint;
  decimals: number;
  multiplier: Multiplier | null;
  poolPrice: number | null;
  reference: Reference | null;
}): Omit<Holding, "sell" | "tiny"> {
  const rawQty = Number(a.amountRaw) / 10 ** a.decimals;
  const shares = a.multiplier ? sharesFromAmount(a.amountRaw.toString(), a.decimals, a.multiplier) : null;
  const ps = a.multiplier && a.poolPrice ? a.poolPrice / a.multiplier.effective : null;
  return {
    ticker: a.ticker,
    mint: a.mint,
    rawQty,
    multiplier: a.multiplier?.effective ?? null,
    shares,
    valuePool: shares !== null && ps !== null ? shares * ps : null,
    valueRef: shares !== null && a.reference ? shares * a.reference.price : null,
  };
}

export async function fetchTokenAccounts(owner: string): Promise<TokenAccountsResult> {
  takeGlobal("addressRpc"); // 全利用者の合計の上限。アドレスは保存しない
  return rpc<TokenAccountsResult>("getTokenAccountsByOwner", [owner, { programId: TOKEN_2022 }, { encoding: "jsonParsed" }]);
}
