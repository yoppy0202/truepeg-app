// Solana RPC: mint のアカウントから Token-2022 の scaledUiAmountConfig を読む。
import { redact } from "./limits";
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

export const rpcUrl = () => process.env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";

const rg = globalThis as unknown as { __rpcOkAt?: number };
/** RPC の最後の成功時刻（ミリ秒）。まだ成功が無ければ null（/api/health 用） */
export const rpcLastOkMs = (): number | null => rg.__rpcOkAt ?? null;

export async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  let res: Response;
  try {
    res = await fetch(rpcUrl(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      cache: "no-store",
    });
  } catch {
    // 通信エラーの原因（cause）には URL（= キー）が入りうる。握って、URL を含まない文言に置き換える
    throw new Error("Solana RPC unreachable");
  }
  if (!res.ok) throw new Error(`Solana RPC ${res.status}`);
  const j = (await res.json().catch(() => ({}))) as { result?: T; error?: { message?: string } };
  if (j.error || j.result === undefined) throw new Error(`Solana RPC: ${redact(j.error?.message ?? "empty")}`);
  rg.__rpcOkAt = Date.now();
  return j.result;
}

export type MintInfo = { decimals: number; multiplier: Multiplier | null };

export function parseDecimals(account: ParsedMint | null | undefined): number | null {
  const d = (account?.data?.parsed?.info as { decimals?: unknown } | undefined)?.decimals;
  return typeof d === "number" ? d : null;
}

/** mint の一覧をまとめて 1 回の RPC（getMultipleAccounts）で読む。読めなかった mint は null。 */
export async function fetchMintInfos(mints: string[], nowSec = Math.floor(Date.now() / 1000)) {
  const out = new Map<string, MintInfo | null>();
  if (mints.length === 0) return out;
  const r = await rpc<{ value: (ParsedMint | null)[] }>("getMultipleAccounts", [mints, { encoding: "jsonParsed" }]);
  mints.forEach((m, i) => {
    const decimals = parseDecimals(r.value[i]);
    out.set(m, decimals === null ? null : { decimals, multiplier: parseMultiplier(r.value[i], nowSec) });
  });
  return out;
}

/** 倍率だけが要るとき用 */
export async function fetchMultipliers(mints: string[], nowSec = Math.floor(Date.now() / 1000)) {
  const infos = await fetchMintInfos(mints, nowSec);
  return new Map([...infos].map(([k, v]) => [k, v?.multiplier ?? null]));
}
