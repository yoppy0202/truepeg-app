// Solana RPC: mint のアカウントから Token-2022 の scaledUiAmountConfig を読む。
import type { Multiplier } from "./types";

const num = (x: unknown): number | null => {
  const n = typeof x === "string" || typeof x === "number" ? Number(x) : NaN;
  return Number.isFinite(n) ? n : null;
};

/**
 * 有効な倍率 = 有効時刻を過ぎていれば newMultiplier、そうでなければ multiplier。
 * 予定あり = 有効時刻が未来で、値が現在の倍率と違う。
 */
export function effectiveMultiplier(
  stored: number,
  next: number | null,
  effectiveAt: number,
  nowSec: number,
): Multiplier {
  const hasNext = next !== null && next > 0 && effectiveAt > 0;
  const passed = hasNext && nowSec >= effectiveAt;
  return {
    effective: passed ? (next as number) : stored,
    stored,
    next: hasNext ? next : null,
    effectiveAt: hasNext ? effectiveAt : 0,
    pending: hasNext && !passed && next !== stored,
  };
}

type ParsedMint = {
  data?: { parsed?: { info?: { extensions?: { extension?: string; state?: Record<string, unknown> }[] } } };
};

/** getAccountInfo（jsonParsed）の value から倍率を取り出す。scaledUiAmountConfig が無ければ null。 */
export function parseMultiplier(account: ParsedMint | null | undefined, nowSec: number): Multiplier | null {
  const exts = account?.data?.parsed?.info?.extensions ?? [];
  const s = exts.find((e) => e.extension === "scaledUiAmountConfig")?.state;
  if (!s) return null;
  const stored = num(s.multiplier);
  if (stored === null || stored <= 0) return null;
  return effectiveMultiplier(stored, num(s.newMultiplier), num(s.newMultiplierEffectiveTimestamp) ?? 0, nowSec);
}

const rpcUrl = () => process.env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";

/** mint の一覧をまとめて 1 回の RPC（getMultipleAccounts）で読む。読めなかった mint は null。 */
export async function fetchMultipliers(mints: string[], nowSec = Math.floor(Date.now() / 1000)) {
  const out = new Map<string, Multiplier | null>();
  if (mints.length === 0) return out;
  const res = await fetch(rpcUrl(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getMultipleAccounts",
      params: [mints, { encoding: "jsonParsed" }],
    }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Solana RPC ${res.status}`);
  const j = (await res.json()) as { result?: { value?: (ParsedMint | null)[] }; error?: { message?: string } };
  if (j.error) throw new Error(`Solana RPC: ${j.error.message ?? "error"}`);
  const values = j.result?.value ?? [];
  mints.forEach((m, i) => out.set(m, parseMultiplier(values[i], nowSec)));
  return out;
}
