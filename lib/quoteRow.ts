// Size ladder の 1 行（1 つの額の見積もり）が、応答の種類ごとにどう見えるか。
// - 経路が無い（流動性が足りない）: 「No route at this size」。失敗ではなく結果（Largest size の計算では、見積もりが無い額として数えない）
// - 上限（429・503）・混雑・時間切れ・通信エラー: 「Quote unavailable — try again」と、その行だけ取り直せるボタン。成功した行は残す
import { limitNotice } from "./limitNotice";
import type { SizeQuote } from "./jupiter";

export type RowState = "loading" | "ok" | "none" | "error";

export const NO_ROUTE_TEXT = "No route at this size";
export const UNAVAILABLE_TEXT = "Quote unavailable — try again";

/** /api/quote の応答（状態コードと本文）から、行の状態を決める。limit は 429・503 のときの注意文（無ければ null） */
export function rowFromResponse(status: number, body: { ok?: boolean; quote?: SizeQuote; reason?: string; retryAfterSec?: unknown } | null, retryAfterHeader?: string | null): { state: RowState; quote?: SizeQuote; limit: string | null } {
  const limit = limitNotice(status, body, retryAfterHeader);
  if (limit) return { state: "error", limit };
  if (status !== 200 || !body) return { state: "error", limit: null };
  if (body.ok && body.quote) return { state: "ok", quote: body.quote, limit: null };
  return { state: body.reason === NO_ROUTE_TEXT ? "none" : "error", limit: null };
}

/** 行に出す文言（読み込み中・結果なし） */
export function rowText(state: RowState): string {
  return state === "loading" ? "Getting a quote…" : state === "none" ? NO_ROUTE_TEXT : UNAVAILABLE_TEXT;
}
