// 銘柄のアイコン（指示 31）。URL は CoinGecko の既存の応答（tokens/multi の image_url など）に付いているものだけを使う。新しい外部の呼び出しは足さない。
// 画像の配信元は CSP の img-src に書いたものだけ（next.config.mjs と同じ一覧）。それ以外・読めない・「画像なし」の既定画像は捨てて、頭文字の丸にする。

// 実測（2026-12-09、/api/board の 35 銘柄すべて）: tokens/multi の image_url の配信元は coin-images.coingecko.com だけ。CSP の img-src（next.config.mjs）も同じ 1 つ
export const ICON_HOSTS = ["coin-images.coingecko.com"] as const;

/** 安全に <img src> に使える URL か。https・許可した配信元・「missing」の既定画像でないもの。使えなければ undefined */
export function safeIconUrl(u: unknown): string | undefined {
  if (typeof u !== "string" || u.length > 400) return undefined;
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || !(ICON_HOSTS as readonly string[]).includes(url.hostname)) return undefined;
  if (/missing/i.test(url.pathname)) return undefined;
  return url.toString();
}

/** 頭文字の丸に使う 1 文字（ティッカーの最初の英数字。無ければ「?」） */
export const initialOf = (ticker: string): string => (ticker.match(/[A-Za-z0-9]/)?.[0] ?? "?").toUpperCase();
