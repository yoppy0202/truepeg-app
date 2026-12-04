// チェーン上で確かめた流動性: プールのアドレスが所有するトークン口座（Token と Token-2022）の残高を Solana RPC で読み、
// xStock 側 × プール価格 + 相手側（USD など）で評価額を出す。読めないプールは「unverified」（値を作らない）。
// 実測（2026-12-03）: Orca・Raydium CLMM・Meteora DLMM・Byreal・PancakeSwap v3 は、プールのアドレス自身がトークン口座を所有しており読める。
// Meteora DAMM v2・Manifest・FluxBeam は、プールのアドレスが口座を所有しておらず（権限の別口座・共有ボールト）この方法では読めない。
// 読み方（2026-12-04）: 初回だけ getTokenAccountsByOwner でボールト（トークン口座）のアドレスを調べて覚え、以後は getMultipleAccounts で
// ボールトを 100 件ずつまとめて読む（35 プール ≒ 70 ボールト = 1 回）。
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

/** verifying = まだ読んでいない（読み取り中）。確かめ終わるまで表示値のまま、判定は従来の規則 */
export type LiquidityState = "onchain" | "empty" | "unverified" | "verifying";

/**
 * 表示する流動性: 確かめられたらチェーン上の値。表示値（CoinGecko）の 10% 未満なら Empty pool。
 * 読めなければ表示値のまま（unverified）。読み取り中なら verifying（表示値のまま。Empty pool とも比較可能とも決めつけない）
 */
export function classifyLiquidity(
  displayedUsd: number | null,
  onchainUsd: number | null,
  verifying = false,
): { state: LiquidityState; usd: number | null } {
  if (onchainUsd === null) return { state: verifying ? "verifying" : "unverified", usd: displayedUsd };
  if (displayedUsd !== null && displayedUsd > 0 && onchainUsd < displayedUsd * EMPTY_RATIO) return { state: "empty", usd: onchainUsd };
  return { state: "onchain", usd: onchainUsd };
}

type ParsedInfo = { mint?: string; tokenAmount?: { amount?: string; decimals?: number } };
type ParsedAccount = { data?: { parsed?: { info?: ParsedInfo } } };
type ParsedAccounts = { value?: { pubkey?: string; account?: ParsedAccount }[] };

function toBalance(a: ParsedAccount | null | undefined): TokenBalance | null {
  const i = a?.data?.parsed?.info;
  // 生の数量（amount ÷ 10^decimals）を使う。uiAmount は倍率込み（scaledUiAmount）なので、プール価格（生のトークン 1 枚）に掛けると倍率が二重になる
  const raw = Number(i?.tokenAmount?.amount);
  const dec = i?.tokenAmount?.decimals;
  return i?.mint && Number.isFinite(raw) && typeof dec === "number" ? { mint: i.mint, amount: raw / 10 ** dec } : null;
}

export function parseBalances(r: ParsedAccounts | null | undefined): TokenBalance[] {
  return (r?.value ?? []).flatMap((a) => toBalance(a.account) ?? []);
}

/** getMultipleAccounts（jsonParsed）の結果を、ボールトの順のまま残高にする。口座が無い・読めない要素は null */
export function parseVaultBalances(r: { value?: (ParsedAccount | null)[] } | null | undefined, n: number): (TokenBalance | null)[] {
  return Array.from({ length: n }, (_, i) => toBalance(r?.value?.[i]));
}

/** プールのアドレスが所有するトークン口座（ボールト）のアドレスと残高。RPC 2 回（Token と Token-2022）。口座が無ければ空 */
export async function discoverVaults(pool: string): Promise<{ keys: string[]; balances: TokenBalance[] }> {
  const keys: string[] = [];
  const balances: TokenBalance[] = [];
  for (const programId of [TOKEN_PROGRAM, TOKEN_2022_PROGRAM]) {
    g.__onchainCalls = (g.__onchainCalls ?? 0) + 1;
    const r = await rpc<ParsedAccounts>("getTokenAccountsByOwner", [pool, { programId }, { encoding: "jsonParsed" }]);
    for (const a of r.value ?? []) {
      const b = toBalance(a.account);
      if (a.pubkey && b) {
        keys.push(a.pubkey);
        balances.push(b);
      }
    }
  }
  return { keys, balances };
}

/** ボールトの残高を 1 回の RPC で読む（100 件まで）。読めなかった要素は null */
export async function readVaults(keys: string[]): Promise<(TokenBalance | null)[]> {
  g.__onchainCalls = (g.__onchainCalls ?? 0) + 1;
  const r = await rpc<{ value?: (ParsedAccount | null)[] }>("getMultipleAccounts", [keys, { encoding: "jsonParsed" }]);
  return parseVaultBalances(r, keys.length);
}

type Entry = { at: number; balances: TokenBalance[] | null };
/** keys = ボールトのアドレス。null = 口座が 1 つも無い（この方法では読めない DEX） */
type Vaults = { at: number; keys: string[] | null };
const g = globalThis as unknown as {
  __onchain?: Map<string, Entry>;
  __vaults?: Map<string, Vaults>;
  __onchainRuns?: Map<string, Promise<void>>;
  __onchainCalls?: number;
};

// 公開 RPC は回数制限が厳しい（実測: getTokenAccountsByOwner は並列 3 本・間隔 120ms や 2 本・250ms だと 429 が多発）。
// 調べる側（getTokenAccountsByOwner）は 1 本ずつ間隔 350ms、失敗したら待ってから 3 回まで再試行する
const GAP_MS = 350;
const RETRIES = 3;
const MULTI_MAX = 100;
/** ボールトのアドレスを調べ直す間隔。プールのボールトは作られたら変わらないが、読めない DEX が対応して読めるようになる場合に備える */
export const VAULT_TTL_MS = 6 * 3600_000;
/** 読み取りの失敗（通信・429）は短く（1 分）で読み直す */
const FAILED_RETRY_MS = 60_000;
/** 初回に待つ上限（詳細ページ用）。超えたら、残りは unverified のまま返し、裏で読み続ける */
const COLD_WAIT_MS = 10_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** この起動からの RPC 呼び出し回数（報告用） */
export const onchainCalls = () => g.__onchainCalls ?? 0;

async function retry<T>(f: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await f();
    } catch (e) {
      if (attempt >= RETRIES) throw e;
      await sleep(1500 * (attempt + 1));
    }
  }
}

async function refresh(pools: string[]): Promise<void> {
  const cache = (g.__onchain ??= new Map());
  const vaults = (g.__vaults ??= new Map());
  const failedAt = () => Date.now() - ONCHAIN_TTL_MS + FAILED_RETRY_MS; // 1 分後に読み直す印
  const now = Date.now();
  const known = pools.filter((p) => {
    const v = vaults.get(p);
    return v !== undefined && now - v.at < VAULT_TTL_MS;
  });
  const toDiscover = pools.filter((p) => !known.includes(p));

  // ① ボールトが分かっているプール: まとめて 1 回（100 件ずつ）
  const readable = known.filter((p) => vaults.get(p)?.keys);
  for (const p of known) if (!vaults.get(p)?.keys) cache.set(p, { at: Date.now(), balances: null }); // 読めない DEX は RPC を使わない
  for (let i = 0; i < readable.length; ) {
    // 1 回に 100 件まで（プール単位で詰める）
    const chunk: string[] = [];
    let n = 0;
    while (i < readable.length && n + (vaults.get(readable[i])?.keys?.length ?? 0) <= MULTI_MAX) {
      chunk.push(readable[i]);
      n += vaults.get(readable[i])?.keys?.length ?? 0;
      i++;
    }
    if (chunk.length === 0) toDiscover.push(readable[i++]); // 100 件を超えるプール（想定外）は調べ直し
    const keys = chunk.flatMap((p) => vaults.get(p)?.keys ?? []);
    if (keys.length === 0) continue;
    try {
      const read = await retry(() => readVaults(keys));
      let k = 0;
      for (const p of chunk) {
        const own = vaults.get(p)?.keys ?? [];
        const part = read.slice(k, k + own.length);
        k += own.length;
        if (part.every((b): b is TokenBalance => b !== null)) cache.set(p, { at: Date.now(), balances: part });
        else vaults.delete(p); // ボールトが無くなった・形が違う: 次の更新で調べ直す（今回は前の値のまま）
      }
    } catch {
      for (const p of chunk) cache.set(p, { at: failedAt(), balances: cache.get(p)?.balances ?? null });
    }
  }

  // ② 初回（または 6 時間ごと）: ボールトのアドレスを調べる。1 本ずつ間隔を置く
  for (const p of toDiscover) {
    try {
      const d = await retry(() => discoverVaults(p));
      vaults.set(p, { at: Date.now(), keys: d.keys.length ? d.keys : null });
      cache.set(p, { at: Date.now(), balances: d.keys.length ? d.balances : null });
    } catch {
      cache.set(p, { at: failedAt(), balances: cache.get(p)?.balances ?? null });
    }
    await sleep(GAP_MS);
  }
}

/** まだ一度も読んでいない（読み取り中の）プール */
export function verifyingPools(pools: string[]): Set<string> {
  const cache = (g.__onchain ??= new Map());
  return new Set(pools.filter((p) => !cache.has(p)));
}

/**
 * プールの残高を返す（10 分キャッシュ）。キャッシュが無いプールがあれば、読み取りを始めて最大 waitMs まで待つ
 * （0 なら待たない。残りは null のまま返し、裏で読み続ける。verifyingPools で「読み取り中」と分かる）。
 * 期限切れだけなら、古い値をそのまま返して裏で読み直す（待たせない）。読めなかったプールは null。
 */
export async function getPoolBalances(pools: string[], now = Date.now(), waitMs = COLD_WAIT_MS): Promise<Map<string, TokenBalance[] | null>> {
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
  if (missing.length) {
    const p = run(missing);
    p.catch(() => {}); // 裏で読み続ける分の失敗は握りつぶさず、次の更新で読み直す
    if (waitMs > 0) await Promise.race([p, sleep(waitMs)]);
  }
  if (expired.length) void run(expired);
  return new Map(pools.map((p) => [p, cache.get(p)?.balances ?? null]));
}
