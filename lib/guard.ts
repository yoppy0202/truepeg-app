// 公開時の安全対策のうち、API ルートで使うもの: IP の取り方・429・入力の検査・エラー応答。数える側（メモリ内）は limits.ts。
import { NextResponse } from "next/server";
import { Busy, redact, takeIp, type Bucket } from "./limits";
import { loadUniverse } from "./universe";

// ---- クライアントの IP ----
/**
 * IP の取り方: 配置先のプロキシが X-Forwarded-For の末尾に付け足す値だけを信用する。利用者が自分で付けた値は、それより左にある。
 * 信用するプロキシの段数は TRUSTED_PROXY_HOPS（既定 1）。右から数えてその段の値を使う。
 * Render の公式ドキュメントには、クライアント IP のヘッダ・段数の記載が見つからなかった（2026-12-04 に確認）ため、
 * 配置後に実際の経路で確かめて段数を合わせる（README の運用の注意）。ヘッダが無いときは "unknown"（全員で 1 つの枠を共有 = 厳しめ）。
 */
export function clientIp(headers: Headers, hops = Number(process.env.TRUSTED_PROXY_HOPS) || 1): string {
  const parts = (headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const ip = parts[parts.length - hops];
  return ip && ip.length <= 64 ? ip : "unknown";
}

/** 制限に掛かったら 429 を返す（掛からなければ null） */
export function limitRequest(req: Request, bucket: Bucket): NextResponse | null {
  const t = takeIp(clientIp(req.headers), bucket);
  if (t.ok) return null;
  return NextResponse.json({ error: `Too many requests. Try again in ${t.retryAfterSec} s.`, retryAfterSec: t.retryAfterSec }, { status: 429, headers: { "Retry-After": String(t.retryAfterSec) } });
}

// ---- 入力の検査 ----
const TICKER_RE = /^[A-Za-z0-9]{1,12}$/;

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
