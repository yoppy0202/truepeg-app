// 呼び出しの制限（IP ごと・全体）と、エラー文字列の伏せ字。他の lib から読めるように、重い import を持たない。
// ---- IP ごとの制限（1 分あたり）----
// 根拠: Jupiter（キー無し）は約 0.5 回/秒 = 30 回/分で、見積もりは全体で直列（2.2 秒間隔 = 最大 約 27 回/分）。
// Check a trade の 1 回の確認は見積もり 4 件（$1k・$10k・$100k・入力額）なので、1 人 6 回/分 = 約 1.5 回の確認/分まで。
// アドレスの照会は RPC を 1 回使う（結果は保存しない）ので 6 回/分。それ以外（一覧・詳細・資金の流れ・warm）は 60 回/分。
export const IP_LIMITS = { quote: 6, address: 6, other: 60 } as const;
export type Bucket = keyof typeof IP_LIMITS;
const WINDOW_MS = 60_000;

// ---- 全利用者の合計の上限（超えたら busy）----
// Jupiter の見積もり: 20 回/分（直列の上限 約 27 回/分より低く、他の用途の余裕を残す）・4,000 回/日（背景の確認の分を見込んで 2,000 から引き上げ。公式の記載: キー無しは 0.5 回/秒 = 30 回/分で、日・月の上限の記載は見つからなかった）
// アドレス照会の RPC: 30 回/分・3,000 回/日（無料枠のプロバイダ RPC の上限を使い切らないため）
export const GLOBAL_LIMITS = {
  jupiter: { perMin: 20, perDay: 4_000 },
  addressRpc: { perMin: 30, perDay: 3_000 },
  // Pool quote（プールの状態から計算）の RPC（getMultipleAccounts の 1 回 = 1 件）。Jupiter・アドレス照会とは別枠。
  // 1 日 1,500 回 = 範囲外の行 10 行を 10 分ごとに取り直して約 1,440 回（1 行 1 回）に、詳細・Check a trade を開いた分を足した目安。1 分 20 回 = 1 行 2 回として 10 行/分
  poolQuoteRpc: { perMin: 20, perDay: 1_500 },
} as const;
export type GlobalName = keyof typeof GLOBAL_LIMITS;

export class Busy extends Error {
  constructor() {
    super("busy, try again later");
  }
}

type Store = {
  ip: Map<string, number[]>;
  global: Map<string, { min: number[]; day: string; dayCount: number }>;
  lastSweep: number;
};
const g = globalThis as unknown as { __guard?: Store };
const st: Store = (g.__guard ??= { ip: new Map(), global: new Map(), lastSweep: 0 });

/** 上限に当たった回数（この起動から。/api/budget で見る。原因の特定用） */
const refused = { ip: {} as Record<string, number>, global: {} as Record<string, number> };
export const refusedCounts = () => refused;

/** テスト用: 状態を空にする */
export function resetGuard() {
  st.ip.clear();
  st.global.clear();
  st.lastSweep = 0;
}

export type Take = { ok: true } | { ok: false; retryAfterSec: number };

/** IP ごとの 1 分あたりの回数。超えたら待つ秒数を返す */
export function takeIp(ip: string, bucket: Bucket, now = Date.now()): Take {
  if (now - st.lastSweep > WINDOW_MS) {
    st.lastSweep = now;
    for (const [k, v] of st.ip) if (v.length === 0 || now - v[v.length - 1] >= WINDOW_MS) st.ip.delete(k);
  }
  const key = `${bucket}:${ip}`;
  const hits = (st.ip.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (hits.length >= IP_LIMITS[bucket]) {
    refused.ip[bucket] = (refused.ip[bucket] ?? 0) + 1;
    st.ip.set(key, hits);
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((hits[0] + WINDOW_MS - now) / 1000)) };
  }
  hits.push(now);
  st.ip.set(key, hits);
  return { ok: true };
}

/** 全体の上限（1 分・1 日、UTC）。超えたら Busy を投げる */
export function takeGlobal(name: GlobalName, now = Date.now()): void {
  const lim = GLOBAL_LIMITS[name];
  const day = new Date(now).toISOString().slice(0, 10);
  const s = st.global.get(name) ?? { min: [], day, dayCount: 0 };
  if (s.day !== day) {
    s.day = day;
    s.dayCount = 0;
  }
  s.min = s.min.filter((t) => now - t < WINDOW_MS);
  st.global.set(name, s);
  if (s.min.length >= lim.perMin || s.dayCount >= lim.perDay) {
    refused.global[name] = (refused.global[name] ?? 0) + 1;
    throw new Busy();
  }
  s.min.push(now);
  s.dayCount += 1;
}

// ---- エラーの伏せ字 ----
/** 伏せる値（環境変数の値と、URL の中のキーになりうる部分） */
function secrets(): string[] {
  const out: string[] = [];
  for (const name of ["SOLANA_RPC_URL", "COINGECKO_API_KEY"]) {
    const v = (process.env[name] ?? "").trim();
    if (!v) continue;
    out.push(v);
    try {
      const u = new URL(v);
      out.push(u.host, ...u.pathname.split("/"), ...[...u.searchParams.values()], u.username, u.password);
    } catch {
      // URL でない値（キー）はそのまま
    }
  }
  return out.filter((s) => s.length >= 6).sort((a, b) => b.length - a.length);
}

/** 文字列から URL・キー・RPC の URL の一部を取り除く（ログ・応答の両方に使う） */
export function redact(text: string): string {
  let s = text.replace(/https?:\/\/\S+/gi, "<url>").replace(/CG-[A-Za-z0-9_-]{6,}/g, "<redacted>");
  for (const v of secrets()) s = s.split(v).join("<redacted>");
  return s;
}

