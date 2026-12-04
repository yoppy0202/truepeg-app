// 画面の用語と 1 行の説明。ツールチップと /glossary は同じ文を使う（正本: WORDING_truepeg_v1.md）。
export const GLOSSARY = [
  ["Price per share", "Pool price divided by the token's multiplier, so it is comparable with one share of the stock."],
  ["Reference price", "Median of the five most-traded perpetual futures for this stock. The ± range (confidence) covers differences between venues and how old the quotes are."],
  ["Confidence", "The ± range around the reference price. It covers differences between venues and how old the quotes are."],
  ["Premium / Discount", "How far the token trades above (premium) or below (discount) the reference price."],
  ["In line", "\"In line\" means the gap is smaller than the confidence range, so it may not be real."],
  ["Without multiplier", "The gap you would see if the multiplier were ignored, as many trackers do."],
  ["Multiplier", "Set onchain by the issuer. It grows with reinvested dividends and changes with stock splits."],
  ["Next multiplier", "A new multiplier already published onchain, with its activation time."],
  ["Liquidity", "USD value of the tokens in the pool."],
  ["onchain / unverified", "onchain: TruePeg read the pool's token accounts and verified the liquidity figure. unverified: the accounts could not be read, so the displayed figure is shown as is. verifying…: the first read is still running; the displayed figure is shown as is and the verdict follows the usual rules."],
  ["Empty pool", "The pool's token accounts, read onchain, hold under 10% of the displayed liquidity. Liquidity figures can lag for empty concentrated-liquidity pools; TruePeg reads the pool's token accounts onchain."],
  ["Low liquidity", "Under $50k in the main pool. Prices here move easily and may not be tradable at size."],
  ["Stale price", "Few recent trades (the last one over 30 minutes ago, or under 5 in the last hour): the pool price may be out of date, so TruePeg does not judge it."],
  ["quote-checked", "A verdict that was checked against a $1,000 Jupiter quote (Sell and Buy, price per share after the multiplier), not only the CoinGecko pool price. unconfirmed: the quote could not confirm it (no route, busy, or it points the other way)."],
  ["Stale pool price", "The pool price is away from the reference, but a $1,000 quote is in line with it. The verdict is In line."],
  ["Market hours", "US stock market hours. Outside them the stock itself does not trade."],
  ["Updated", "Pool prices and futures are taken together at this time."],
  ["Price spread across pools", "Highest minus lowest price among active pools with at least $10k liquidity."],
  ["vs reference price", "The quote's price per share against the reference price. Sell: negative means you receive less than the reference. Buy: positive means you pay more."],
  ["Price impact", "How far the quote at this size moves from the main pool's current price per share. It grows with size: negative when selling, positive when buying."],
  ["Unreliable pool price", "The main pool's price per share is 20% or more away from the reference price. The pool is probably empty or stale; do not read its price as a market price."],
  ["Onchain balance", "The token amount stored onchain. It does not change when the multiplier changes."],
  ["Displayed balance (shares)", "Onchain balance × multiplier. This is what wallets show."],
  ["Pools paired against it", "Pools where another token (often a memecoin) is priced in this stock token instead of SOL or USDC."],
  ["Turnover vs liquidity", "24h volume of the pools paired against this token, divided by the token's own USD liquidity. High values mean heavy flow through a small pool."],
  ["Quote age", "Seconds since a futures market last traded. CoinGecko republishes each futures row about every 10 minutes."],
  ["Txn (1h)", "Number of trades (buys plus sells) in the pool in the last hour."],
] as const;

export type Term = (typeof GLOSSARY)[number][0];

const MAP: Record<string, string> = Object.fromEntries(GLOSSARY);

/** 用語 → 1 行の説明（ツールチップ用）。未登録なら undefined */
export const tip = (term: Term | string): string | undefined => MAP[term];
