// サーバー側（lib/checks.ts・lib/band.ts・lib/fairvalue.ts）が作る英語の文の日本語訳。
// 固定の文は完全一致、数値を含む文はパターンで訳す。当たらない文は英語のまま出る（訳していないものは報告に書く）。
const EXACT: Record<string, string> = {
  "Market hours": "市場の時間",
  "Liquidity (main pool)": "流動性（メインのプール）",
  "Price freshness (last trade)": "価格の新しさ（最後の約定）",
  "Next multiplier": "次の倍率",
  "Flow through this token (turnover vs liquidity)": "このトークンの取引量（流動性に対する出来高）",
  "Market open": "取引中",
  "Market closed": "休場中",
  "Pre-market": "プレマーケット",
  "After hours": "時間外取引",
  "Liquidity unavailable": "流動性を取得できません",
  "Last trade within 5 minutes": "最後の約定は 5 分以内",
  "Last trade within 15 minutes": "最後の約定は 15 分以内",
  "Last trade within 30 minutes": "最後の約定は 30 分以内",
  "Last trade within 1 hour": "最後の約定は 1 時間以内",
  "No trade in the last hour": "直近 1 時間に約定なし",
  "Last trade time unavailable": "最後の約定の時刻を取得できません",
  "Multiplier unavailable": "倍率を取得できません",
  "No change scheduled": "変更の予定なし",
  "No flow data for pools paired against this token": "このトークンを建値にしたプールのデータなし",
  "no reference": "参照なし",
  "reference temporarily unavailable": "参照価格を一時的に取得できません",
  "no pool price": "プール価格なし",
  "time gap unknown": "価格の古さの影響が不明",
  "few recent trades: the pool price may be out of date": "最近の約定が少なく、プール価格が古い可能性があります",
  "empty pool (onchain liquidity is under 10% of the displayed figure)": "プールが空（オンチェーンの流動性が、表示額の 10% 未満）",
  "thin pool (reserves under $50k)": "流動性が低い（$50k未満）",
  "pool price and quote disagree": "プール価格と見積もりが食い違っています",
  "within 5 min": "5 分以内",
  "within 15 min": "15 分以内",
  "within 30 min": "30 分以内",
  "within 1 hour": "1 時間以内",
  "over 1 hour ago": "1 時間より前",
  unknown: "不明",
  "No route at this size": "この金額では経路がありません",
  "Quote unavailable — try again": "見積もりを取得できません — もう一度試してください",
  "TruePeg is busy. Try again in a minute.": "TruePeg が混み合っています。1 分ほど待ってからもう一度お試しください。",
};

const PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Market closed · opens in (.+)$/, (m) => `休場中 · 開場まで ${m[1]}`],
  [/^(.+) in the main pool(.*)$/, (m) => `メインのプールに ${m[1]}${m[2]
    .replace(" (verified onchain)", "（オンチェーンで確認済み）")
    .replace(" (onchain; the displayed figure is much higher)", "（オンチェーン。表示額はこれよりかなり大きい）")
    .replace(" (displayed value; not verified onchain)", "（表示値。オンチェーンでは未確認）")
    .replace(" (displayed value; verifying onchain)", "（表示値。オンチェーンで確認中）")}`],
  [/^New multiplier (\S+) activates in (.+)$/, (m) => `新しい倍率 ${m[1]} は ${m[2]} 後に有効になります`],
  [/^New multiplier activated (.+) ago$/, (m) => `新しい倍率は ${m[1]} 前に有効になりました`],
  [/^(\S+) activates in (.+?)( \(not within 24 hours\))?$/, (m) => `${m[1]} は ${m[2]} 後に有効${m[3] ? "（24 時間以内ではありません）" : ""}`],
  [/^(\S+)× turnover vs liquidity$/, (m) => `流動性の ${m[1]} 倍の出来高`],
  [/^The (\d+) newest pools were all created in the last (\d+) (minute|hour)s?\.$/, (m) => `新しい ${m[1]} 件のプールは、すべて直近 ${m[2]} ${m[3] === "minute" ? "分" : "時間"}以内に作られました。`],
  [/^The newest pool was created in the last (\d+) (minute|hour)s?\.$/, (m) => `最も新しいプールは、直近 ${m[1]} ${m[2] === "minute" ? "分" : "時間"}以内に作られました。`],
  [/^(\d+) created in the last 24 hours(?:, (\d+) in the last 7 days)?\.$/, (m) => `直近 24 時間に ${m[1]} 件が作られました${m[2] ? `（7 日間では ${m[2]} 件）` : ""}。`],
  [/^(\d+)m ago$/, (m) => `${m[1]} 分前`],
  [/^(\d+)h ago$/, (m) => `${m[1]} 時間前`],
  [/^(\d+)d ago$/, (m) => `${m[1]} 日前`],
  [/^Too many requests\. Try again in (\d+) seconds\.$/, (m) => `リクエストが多すぎます。${m[1]} 秒後にもう一度お試しください。`],
];

export function dynJa(text: string): string {
  const hit = EXACT[text];
  if (hit !== undefined) return hit;
  for (const [re, f] of PATTERNS) {
    const m = text.match(re);
    if (m) return f(m);
  }
  return text;
}
