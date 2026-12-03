// チェーン上で確かめた流動性: プールのアドレスが所有するトークン口座（Token と Token-2022）の残高を Solana RPC で読み、
// xStock 側 × プール価格 + 相手側（USD など）で評価額を出す。読めないプールは「unverified」（値を作らない）。
// 実測（2026-12-03）: Orca・Raydium CLMM・Meteora DLMM・Byreal・PancakeSwap v3 は、プールのアドレス自身がトークン口座を所有しており読める。
// Meteora DAMM v2・Manifest・FluxBeam は、プールのアドレスが口座を所有しておらず（権限の別口座・共有ボールト）この方法では読めない。
import { EMPTY_RATIO, ONCHAIN_TTL_MS } from "./params";
import { rpc } from "./solana";

export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

/** 1 USD として扱うステーブルコイン（USDC・USDT・PYUSD） */
export const STABLE_MINTS: ReadonlySet<string> = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
]);

/** amount = 生の数量（最小単位 ÷ 10^decimals）。倍率は含まない */
export type TokenBalance = { mint: string; amount: number };

export type OnchainQuote = { mint: string | null; priceUsd: number | null };

export type OnchainValue = { usd: number; xUsd: number; quoteUsd: number };

/**
 * 評価額 = xStock 側の数量 × プール価格（生のトークン 1 枚の USD。倍率はすでに価格に入っているので掛けない）+ 相手側の数量 × その USD 価格。
 * 相手側は、quote の mint が分かればその口座、分からなければステーブルコインの口座。値を決められなければ null（unverified）。
 */
export function valueOnchain(balances: TokenBalance[], xMint: string, xPriceUsd: number | null, quote?: OnchainQuote): OnchainValue | null {
  if (balances.length === 0 || xPriceUsd === null || !(xPriceUsd > 0)) return null;
  const sum = (f: (b: TokenBalance) => boolean) => balances.filter(f).reduce((s, b) => s + b.amount, 0);
  const xQty = sum((b) => b.mint === xMint);
  const qMint = quote?.mint ?? null;
  const qAccounts = balances.filter((b) => (qMint ? b.mint === qMint : STABLE_MINTS.has(b.mint)));
  if (qAccounts.length === 0) return null; // 相手側の口座が見つからない: 値を作らない
  const qPrice = qMint === null || STABLE_MINTS.has(qMint) ? 1 : (quote?.priceUsd ?? null);
  if (qPrice === null || !(qPrice > 0)) return null;
  const xUsd = xQty * xPriceUsd;
  const quoteUsd = qAccounts.reduce((s, b) => s + b.amount, 0) * qPrice;
  return { usd: xUsd + quoteUsd, xUsd, quoteUsd };
}

export type LiquidityState = "onchain" | "empty" | "unverified";

/** 表示する流動性: 確かめられたらチェーン上の値。表示値（CoinGecko）の 10% 未満なら Empty pool。読めなければ表示値のまま（unverified） */
export function classifyLiquidity(displayedUsd: number | null, onchainUsd: number | null): { state: LiquidityState; usd: number | null } {
  if (onchainUsd === null) return { state: "unverified", usd: displayedUsd };
  if (displayedUsd !== null && displayedUsd > 0 && onchainUsd < displayedUsd * EMPTY_RATIO) return { state: "empty", usd: onchainUsd };
  return { state: "onchain", usd: onchainUsd };
}

type ParsedAccounts = { value?: { account?: { data?: { parsed?: { info?: { mint?: string; tokenAmount?: { amount?: string; decimals?: number } } } } } }[] };

export function parseBalances(r: ParsedAccounts | null | undefined): TokenBalance[] {
  const out: TokenBalance[] = [];
  for (const a of r?.value ?? []) {
    const i = a.account?.data?.parsed?.info;
    // 生の数量（amount ÷ 10^decimals）を使う。uiAmount は倍率込み（scaledUiAmount）なので、プール価格（生のトークン 1 枚）に掛けると倍率が二重になる
    const raw = Number(i?.tokenAmount?.amount);
    const dec = i?.tokenAmount?.decimals;
    if (i?.mint && Number.isFinite(raw) && typeof dec === "number") out.push({ mint: i.mint, amount: raw / 10 ** dec });
  }
  return out;
}

/** プールのアドレスが所有するトークン口座の残高。RPC 2 回（Token と Token-2022）。口座が無ければ空 */
export async function fetchPoolBalances(pool: string): Promise<TokenBalance[]> {
  const out: TokenBalance[] = [];
  for (const programId of [TOKEN_PROGRAM, TOKEN_2022_PROGRAM]) {
    out.push(...parseBalances(await rpc<ParsedAccounts>("getTokenAccountsByOwner", [pool, { programId }, { encoding: "jsonParsed" }])));
  }
  return out;
}

type Entry = { at: number; balances: TokenBalance[] | null };
const g = globalThis as unknown as { __onchain?: Map<string, Entry>; __onchainRuns?: Map<string, Promise<void>>; __onchainCalls?: number };

// 公開 RPC は getTokenAccountsByOwner の回数制限が厳しい（実測: 並列 3 本・間隔 120ms や 2 本・250ms だと 429 が多発）。1 本ずつ間隔 350ms で読み、失敗したら全体で待ってから 3 回まで再試行する
const CONCURRENCY = 1;
const GAP_MS = 350;
const RETRIES = 3;
/** 読み取りの失敗（通信・429）は短く（1 分）で読み直す。口座が無い（読めない DEX）は通常どおり 10 分 */
const FAILED_RETRY_MS = 60_000;
/** 初回に待つ上限。超えたら、残りは unverified のまま返し、裏で読み続ける */
const COLD_WAIT_MS = 10_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** この起動からの RPC 呼び出し回数（報告用） */
export const onchainCalls = () => g.__onchainCalls ?? 0;

async function refresh(pools: string[]): Promise<void> {
  const cache = (g.__onchain ??= new Map());
  const queue = [...pools];
  const worker = async () => {
    for (let a = queue.shift(); a !== undefined; a = queue.shift()) {
      let balances: TokenBalance[] | null = null;
      let failed = false;
      for (let attempt = 0; attempt <= RETRIES; attempt++) {
        try {
          g.__onchainCalls = (g.__onchainCalls ?? 0) + 2;
          const b = await fetchPoolBalances(a);
          balances = b.length ? b : null; // 口座が 1 つも無い = この方法では読めない（unverified）
          failed = false;
          break;
        } catch {
          failed = true;
          await sleep(1500 * (attempt + 1));
        }
      }
      cache.set(a, { at: failed ? Date.now() - ONCHAIN_TTL_MS + FAILED_RETRY_MS : Date.now(), balances });
      await sleep(GAP_MS);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
}

/**
 * プールの残高を返す（10 分キャッシュ）。キャッシュが無いプールがあれば、最大 10 秒まで待つ（超えた分は unverified のまま返し、裏で読み続ける）。
 * 期限切れだけなら、古い値をそのまま返して裏で読み直す（待たせない）。読めなかったプールは null。
 */
export async function getPoolBalances(pools: string[], now = Date.now()): Promise<Map<string, TokenBalance[] | null>> {
  const cache = (g.__onchain ??= new Map());
  const runs = (g.__onchainRuns ??= new Map());
  const missing = pools.filter((p) => !cache.has(p));
  const expired = pools.filter((p) => cache.has(p) && now - (cache.get(p) as Entry).at >= ONCHAIN_TTL_MS);
  const run = (list: string[]) => {
    const todo = list.filter((p) => !runs.has(p));
    if (todo.length === 0) return Promise.all(list.map((p) => runs.get(p)));
    const pr = refresh(todo).finally(() => todo.forEach((p) => runs.delete(p)));
    todo.forEach((p) => runs.set(p, pr));
    return pr;
  };
  if (missing.length) await Promise.race([run(missing), sleep(COLD_WAIT_MS)]);
  if (expired.length) void run(expired);
  return new Map(pools.map((p) => [p, cache.get(p)?.balances ?? null]));
}
