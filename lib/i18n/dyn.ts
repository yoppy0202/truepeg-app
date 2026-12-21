// サーバー側（lib/checks.ts・lib/band.ts・lib/fairvalue.ts）が作る英語の文の日本語訳。
// 固定の文は完全一致、数値を含む文はパターンで訳す。当たらない文は英語のまま出る（訳していないものは報告に書く）。
export const EXACT: Record<string, string> = {
  "Market hours": "市場の時間",
  "Liquidity (main pool)": "流動性（メインのプール）",
  "Price freshness (last trade)": "価格の新しさ（最後の約定）",
  "Next multiplier": "次の倍率",
  "Flow through this token (turnover vs liquidity)": "このトークンの取引量（流動性に対する出来高）",
  "Market open": "取引中",
  "Outside regular and extended hours": "通常取引・時間外取引の外",
  "Pre-market": "プレマーケット",
  "After hours": "時間外取引",
  "Liquidity unavailable": "流動性を取得できません",
  "Last trade within 5 minutes": "最後の約定は 5分以内",
  "Last trade within 15 minutes": "最後の約定は 15分以内",
  "Last trade within 30 minutes": "最後の約定は 30分以内",
  "Last trade within 1 hour": "最後の約定は 1時間以内",
  "No trade in the last hour": "直近 1時間に約定なし",
  "Last trade time unavailable": "最後の約定の時刻を取得できません",
  "Multiplier unavailable": "倍率を取得できません",
  "No change scheduled": "変更の予定なし",
  "No flow data for pools paired against this token": "このトークンを建値にしたプールのデータなし",
  "no reference": "参照なし",
  "reference temporarily unavailable": "参照価格を一時的に取得できません",
  "no pool price": "プール価格なし",
  "warming up": "準備中: 同じ時刻のプール価格で比べるには、約 10分ぶんの価格の履歴が要ります。",
  "fast market: prices are moving too quickly to compare": "相場の動きが速すぎて、比べられません（参照の時刻の前後で、プール価格が大きく動いています）。",
  "few recent trades: the pool price may be out of date": "最近の約定が少なく、プール価格が古い可能性があります",
  "empty pool (onchain liquidity is under 10% of the displayed figure)": "プールが空（オンチェーンの流動性が、表示額の 10% 未満）",
  "thin pool (reserves under $50k)": "流動性が低い（$50k未満）",
  "Reference prices are temporarily unavailable. Pool data is shown without a verdict.": "参照価格を一時的に取得できません。判定は出さず、プールのデータだけを表示します。",
  "Reference prices are incomplete right now. Tokens without enough futures markets show Not comparable.": "いま参照価格が一部そろっていません。先物の市場が足りないトークンは「比較不可」になります。",
  "reference prices are failing to refresh": "参照価格の更新に失敗しています",
  "reference prices could not be refreshed": "参照価格を更新できませんでした",
  "ledger detail could not be loaded": "RWA 一覧の詳細を読み込めませんでした",
  "no Solana mint starting with Xs in the CoinGecko RWA ledger": "CoinGecko の RWA 一覧に、Xs で始まる Solana のミントがありません",
  "no pool found on CoinGecko": "CoinGecko にプールが見つかりません",
  "no USD pool": "USD 建てのプールがありません",
  "largest USD pool has under $10k liquidity": "最大の USD プールの流動性が $10k 未満です",
  "not on the Board": "一覧にありません",
  "unknown token": "不明なトークンです",
  "invalid address": "Solana のアドレスの形式ではありません",
  "refresh failed": "更新に失敗しました",
  "busy, try again later": "混み合っています。しばらくしてからもう一度お試しください。",
  "side (sell|buy) and amount (1 to 1,000,000 USD) are required": "売買の別と金額（1〜1,000,000 USD）が必要です",
  "CoinGecko's daily call limit is reached, and there is no earlier snapshot yet.": "CoinGecko の 1 日の呼び出し上限に達し、以前のスナップショットもまだありません。",
  "Could not reach the Solana RPC. Try again in a minute.": "Solana の RPC に接続できません。1分ほど待ってからもう一度お試しください。",
  "Could not reach CoinGecko, and there is no earlier snapshot yet. Try again in a minute.": "CoinGecko に接続できず、以前のスナップショットもまだありません。1分ほど待ってからもう一度お試しください。",
  "The data source is unavailable right now. Try again in a minute.": "データの取得元がいま使えません。1分ほど待ってからもう一度お試しください。",
  "This token is not tracked on TruePeg.": "このトークンは TruePeg の対象ではありません。",
  "Quote unavailable": "見積もりを取得できません",
  "Getting a quote…": "見積もりを取得中…",
  "quote unavailable: could not confirm the pool price": "見積もりを取得できず、プール価格を確認できませんでした",
  "within 5 min": "5分以内",
  "within 15 min": "15分以内",
  "within 30 min": "30分以内",
  "within 1 hour": "1時間以内",
  "over 1 hour ago": "1時間より前",
  unknown: "不明",
  "No route at this size": "この金額では経路がありません",
  "Quote unavailable — try again": "見積もりを取得できません — もう一度試してください",
  "TruePeg is busy. Try again in a minute.": "TruePeg が混み合っています。1分ほど待ってからもう一度お試しください。",
};

const PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Outside regular and extended hours · Regular session in (.+)$/, (m) => `通常取引・時間外取引の外 · 通常取引まで ${m[1]}`],
  [/^(.+) in the main pool(.*)$/, (m) => `メインのプールに ${m[1]}${m[2]
    .replace(" (verified onchain)", "（オンチェーンで確認済み）")
    .replace(" (onchain; the displayed figure is much higher)", "（オンチェーン。表示額はこれよりかなり大きい）")
    .replace(" (displayed value; not verified onchain)", "（表示値。オンチェーンでは未確認）")
    .replace(" (displayed value; verifying onchain)", "（表示値。オンチェーンで確認中）")
    .replace(/ · (about|more than) (\S+) within ±1%$/, (_s, k: string, v: string) => ` · 価格の ±1% 以内に${k === "about" ? "約" : ""} ${v}${k === "about" ? "" : "超"}`)}`],
  [/^New multiplier (\S+) activates in (.+)$/, (m) => `新しい倍率 ${m[1]} は ${m[2]} 後に有効になります`],
  [/^New multiplier activated (.+) ago$/, (m) => `新しい倍率は ${m[1]} 前に有効になりました`],
  [/^(\S+) activates in (.+?)( \(not within 24 hours\))?$/, (m) => `${m[1]} は ${m[2]} 後に有効${m[3] ? "（24時間以内ではありません）" : ""}`],
  [/^(\S+)× turnover vs liquidity$/, (m) => `流動性の ${m[1]} 倍の出来高`],
  [/^The (\d+) newest pools were all created in the last (\d+) (minute|hour)s?\.$/, (m) => `新しい ${m[1]}件のプールは、すべて直近 ${m[2]}${m[3] === "minute" ? "分" : "時間"}以内に作られました。`],
  [/^The newest pool was created in the last (\d+) (minute|hour)s?\.$/, (m) => `最も新しいプールは、直近 ${m[1]}${m[2] === "minute" ? "分" : "時間"}以内に作られました。`],
  [/^(\d+) created in the last 24 hours(?:, (\d+) in the last 7 days)?\.$/, (m) => `直近 24時間に ${m[1]}件が作られました${m[2] ? `（7 日間では ${m[2]}件）` : ""}。`],
  [/^(\d+)m ago$/, (m) => `${m[1]}分前`],
  [/^(\d+)h ago$/, (m) => `${m[1]}時間前`],
  [/^(\d+)d ago$/, (m) => `${m[1]} 日前`],
  [/^(.+) is not tracked on TruePeg\.$/, (m) => `${m[1] === "That ticker" ? "そのティッカー" : m[1]} は TruePeg の対象ではありません。`],
  [/^(.+); showing the last snapshot as of (\d\d:\d\d) UTC$/, (m) => `${dynJa(m[1])}。${m[2]} UTC のスナップショットを表示しています`],
  [/^Solana RPC is unreachable \((.*)\): multipliers are unavailable, so per-share prices and verdicts cannot be shown$/, (m) => `Solana の RPC に接続できません（${m[1]}）。倍率を取得できないため、1 株あたりの価格と判定を表示できません`],
  [/^Solana RPC is unreachable \((.*)\): liquidity is shown as displayed and marked unverified$/, (m) => `Solana の RPC に接続できません（${m[1]}）。流動性は表示されている額のままで、未確認の印を付けています`],
  [/^Too many requests\. Try again in (\d+) seconds\.$/, (m) => `リクエストが多すぎます。${m[1]} 秒後にもう一度お試しください。`],
];

/** 画面に出す英語の文に広げる理由の符号（サーバー側は短い符号で持つ）。ここに無い文はそのまま */
export const EN_EXPAND: Record<string, string> = {
  "warming up": "Warming up: comparing like-for-like needs about 10 minutes of price history.",
};

export function dynJa(text: string): string {
  const hit = EXACT[text];
  if (hit !== undefined) return hit;
  for (const [re, f] of PATTERNS) {
    const m = text.match(re);
    if (m) return f(m);
  }
  return text;
}
