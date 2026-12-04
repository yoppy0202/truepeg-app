// 制限に当たったとき（429・503）の画面の文言。赤いエラーにせず、直前の結果を残したまま注意として出す。

/** 429（IP ごとの上限）と 503（全体の上限）だけ文言を返す。それ以外は null（通常のエラー表示） */
export function limitNotice(status: number, body: { retryAfterSec?: unknown } | null | undefined, retryAfterHeader?: string | null): string | null {
  if (status === 429) {
    const n = Number(body?.retryAfterSec ?? retryAfterHeader);
    const sec = Number.isFinite(n) && n > 0 ? Math.ceil(n) : 60;
    return `Too many requests. Try again in ${sec} seconds.`;
  }
  if (status === 503) return "TruePeg is busy. Try again in a minute.";
  return null;
}
