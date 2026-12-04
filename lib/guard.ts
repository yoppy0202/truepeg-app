// 公開時の安全対策のうち、API ルートで使うもの: IP の取り方・429・入力の検査・エラー応答。数える側（メモリ内）は limits.ts。
import { createHash, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { NextResponse } from "next/server";
import { Busy, redact, takeIp, type Bucket } from "./limits";
import { loadUniverse } from "./universe";

// ---- クライアントの IP ----
/** どの方式で取ったか: header = CLIENT_IP_HEADER の値、xff = X-Forwarded-For の右から数えた値、none = 取れなかった（全員で 1 つの枠） */
export type IpMethod = "header" | "xff" | "none";

/**
 * IP の取り方（上から順に、取れたものを使う）:
 * 1. CLIENT_IP_HEADER（例 cf-connecting-ip）が設定されていれば、そのヘッダの値。IP の形でなければ無視して次へ。
 *    Render は Cloudflare の後ろにあり、利用者の IP はこのヘッダに入るという報告がある（公式ドキュメントには無く、実機では未確認）。
 *    Cloudflare を通らない経路があると利用者が偽装できるので、Render 以外では設定しない。
 * 2. X-Forwarded-For の右から TRUSTED_PROXY_HOPS（既定 1）段目。プロキシが付け足した値で、利用者が自分で付けた値はそれより左にある。
 * 3. どちらも取れなければ "unknown"（全員で 1 つの枠を共有 = 厳しめ）。
 */
export function clientIdentity(headers: Headers, env: { header?: string; hops?: number } = {}): { ip: string; method: IpMethod } {
  const name = (env.header ?? process.env.CLIENT_IP_HEADER ?? "").trim().toLowerCase();
  if (name) {
    const v = (headers.get(name) ?? "").trim();
    if (isIP(v)) return { ip: v, method: "header" };
  }
  const hops = env.hops ?? (Number(process.env.TRUSTED_PROXY_HOPS) || 1);
  const parts = (headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const ip = parts[parts.length - hops];
  if (ip && isIP(ip)) return { ip, method: "xff" };
  return { ip: "unknown", method: "none" };
}

export const clientIp = (headers: Headers, hops?: number): string => clientIdentity(headers, { hops }).ip;

const gs = globalThis as unknown as { __ipSalt?: string };
/** 枠の識別子: IP を起動ごとの乱数と混ぜてハッシュ化した先頭 6 文字。IP には戻せない（/api/health 用。IP そのものは返さない） */
export function bucketId(ip: string, salt = (gs.__ipSalt ??= randomBytes(16).toString("hex"))): string {
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 6);
}

/** 制限に掛かったら 429 を返す（掛からなければ null） */
export function limitRequest(req: Request, bucket: Bucket): NextResponse | null {
  const t = takeIp(clientIp(req.headers), bucket);
  if (t.ok) return null;
  return NextResponse.json({ error: `Too many requests. Try again in ${t.retryAfterSec} seconds.`, retryAfterSec: t.retryAfterSec }, { status: 429, headers: { "Retry-After": String(t.retryAfterSec) } });
}

// ---- 入力の検査 ----
/** 形の検査。英数字と「.」（BRK.Bx など）、長さ 1〜12、先頭と末尾は英数字。最終的な判定は対象の一覧との一致 */
export const TICKER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9.]{0,10}[A-Za-z0-9])?$/;

/** 対象の一覧にある ticker だけ通す（大文字小文字は区別せず、一覧の表記を返す）。外れたら null */
export async function knownTicker(raw: string | null | undefined): Promise<string | null> {
  const t = (raw ?? "").trim();
  if (!TICKER_RE.test(t)) return null;
  const uni = await loadUniverse();
  return uni.entries.find((e) => e.ticker.toLowerCase() === t.toLowerCase())?.ticker ?? null;
}

export const badRequest = (msg: string) => NextResponse.json({ error: msg }, { status: 400 });

/** API の失敗応答。内部の情報（URL・キー・スタック・パス）は出さない。ログには伏せた 1 行だけ */
export function errorResponse(e: unknown): NextResponse {
  if (e instanceof Busy) return NextResponse.json({ error: e.message }, { status: 503 });
  const raw = e instanceof Error ? redact(e.message) : "error";
  console.error(`[api] ${raw.slice(0, 200)}`);
  const msg = /daily limit/.test(raw)
    ? "CoinGecko's daily call limit is reached, and there is no earlier snapshot yet."
    : /Solana/.test(raw)
      ? "Could not reach the Solana RPC. Try again in a minute."
      : /unreachable|fetch failed|CoinGecko 5\d\d/.test(raw)
        ? "Could not reach CoinGecko, and there is no earlier snapshot yet. Try again in a minute."
        : "The data source is unavailable right now. Try again in a minute.";
  return NextResponse.json({ error: msg }, { status: 502 });
}
