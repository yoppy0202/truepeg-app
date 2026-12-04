// CoinGecko Pro API クライアント（サーバー側だけで使う）。
// - ヘッダ x-cg-pro-api-key、応答はメモリにキャッシュ（同時要求は 1 本にまとめる）
// - 429 は Retry-After（無ければ 5 秒）待って再試行
// - 1 日の呼び出し上限（既定 3,000、UTC 日付で数える）。超えたら呼ばずに古いキャッシュを返す

// COINGECKO_BASE_URL は、落ちているときの画面を確かめるためだけの上書き（通常は使わない）
const BASE = process.env.COINGECKO_BASE_URL?.trim() || "https://pro-api.coingecko.com/api/v3";

type Entry = { at: number; value: unknown };
type State = {
  cache: Map<string, Entry>;
  inflight: Map<string, Promise<unknown>>;
  day: string;
  calls: number;
};

const g = globalThis as unknown as { __cg?: State };
const state: State = (g.__cg ??= { cache: new Map(), inflight: new Map(), day: "", calls: 0 });

export class BudgetExceeded extends Error {}

/** 1 日（UTC）の上限。既定は本番 6,000・開発 3,000。CG_DAILY_LIMIT で上書き */
export function dailyLimit(): number {
  const n = Number(process.env.CG_DAILY_LIMIT);
  if (Number.isFinite(n) && n > 0) return n;
  return process.env.NODE_ENV === "production" ? 6_000 : 3_000;
}

export function callsToday(): number {
  rollDay();
  return state.calls;
}

function rollDay() {
  const day = new Date().toISOString().slice(0, 10);
  if (state.day !== day) {
    state.day = day;
    state.calls = 0;
  }
}

function key(): string {
  const k = (process.env.COINGECKO_API_KEY ?? "").trim();
  if (!k) throw new Error("CoinGecko API key is not set");
  return k;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchOnce(url: string, retries = 3): Promise<unknown> {
  rollDay();
  if (state.calls >= dailyLimit()) throw new BudgetExceeded(`daily limit ${dailyLimit()} reached`);
  state.calls += 1;
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { "x-cg-pro-api-key": key(), accept: "application/json" },
      cache: "no-store",
    });
  } catch {
    throw new Error("CoinGecko unreachable"); // 通信エラーの原因には URL が入りうるので握って置き換える
  }
  if (res.status === 429 && retries > 0) {
    const wait = Number(res.headers.get("retry-after"));
    await sleep((Number.isFinite(wait) && wait > 0 ? wait : 5) * 1000);
    return fetchOnce(url, retries - 1);
  }
  if (!res.ok) throw new Error(`CoinGecko ${res.status} ${url.replace(BASE, "")}`);
  return res.json();
}

export type CgResult<T> = { data: T; stale: boolean };

/**
 * GET してキャッシュする。ttlMs 以内のキャッシュはそのまま返す。
 * 取得に失敗（上限・通信エラー）したときは古いキャッシュがあればそれを stale として返す。
 */
export async function cgGet<T>(
  path: string,
  params: Record<string, string | number> = {},
  ttlMs = 60_000,
  /** false のとき、失敗しても古いキャッシュを返さず例外にする（同時刻の組を作るときに使う） */
  allowStale = true,
): Promise<CgResult<T>> {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
  const url = `${BASE}${path}${qs ? `?${qs}` : ""}`;
  const hit = state.cache.get(url);
  if (hit && Date.now() - hit.at < ttlMs) return { data: hit.value as T, stale: false };

  let p = state.inflight.get(url);
  if (!p) {
    p = fetchOnce(url).finally(() => state.inflight.delete(url));
    state.inflight.set(url, p);
  }
  try {
    const value = await p;
    state.cache.set(url, { at: Date.now(), value });
    return { data: value as T, stale: false };
  } catch (e) {
    if (hit && allowStale) return { data: hit.value as T, stale: true };
    throw e;
  }
}
