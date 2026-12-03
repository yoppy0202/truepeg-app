# TruePeg (working name)

Corrected, error-banded fair value for tokenized stocks on Solana.

Most trackers show a tokenized stock's raw pool price. That number is often wrong by a lot, for reasons that have nothing to do with the stock:

1. **Dividend / split multipliers.** xStocks are Token-2022 tokens with a `scaledUiAmountConfig` extension. One token is not one share: the on-chain multiplier says how many. After NFLX's 10-for-1 split the raw pool price was ~$600 while the stock traded near $60.
2. **Stale reference prices.** Outside US market hours there is no live spot price, so comparisons use a closing price that is hours old.
3. **Look-alike tokens.** Searching by name returns fake tokens (a "BRK.Bx" pool with $4.9M of liquidity priced at $0.01).

TruePeg divides the pool price by the *effective* on-chain multiplier, compares it with a 24/7 perpetual-futures reference, and shows an error band. A deviation inside the band is reported as "undetermined", not as a signal.

> Not trading advice. TruePeg does not place trades or generate signals.

## Status

Working: Board (all xStocks, corrected per-share price vs a 24/7 futures reference), per-token detail (`/token/[ticker]`: pools, reference breakdown, multiplier, Jupiter sell quotes), Flow (`/flow`: stock-quoted pools and a 36-hour BRK.Bx example), and My holdings (`/holdings`: wallet connect or pasted address, read-only). Reactions are planned.

## Setup

```bash
npm install
cp .env.example .env.local   # then fill in COINGECKO_API_KEY
npm run dev                  # http://localhost:3000
npm test
```

Environment variables (server-side only, never sent to the browser):

| Name | Purpose |
|---|---|
| `COINGECKO_API_KEY` | CoinGecko Pro API key (header `x-cg-pro-api-key`) |
| `SOLANA_RPC_URL` | Solana RPC endpoint. The public endpoint is rate-limited |
| `CG_DAILY_LIMIT` | Optional. Max CoinGecko calls per UTC day (default 3000). Beyond it the server serves cached data |

## How it works

- **Effective multiplier** = `newMultiplier` if its effective timestamp has passed, otherwise `multiplier`. A change is "scheduled" when the timestamp is in the future and the value differs.
- **Per-share price** = pool price ÷ effective multiplier.
- **Reference** = median price of the top 5 perpetual markets by volume that traded in the last 15 minutes. **Error band** = min–max of those 5 markets, at least ±10 bps.
- **Deviation** = per-share ÷ reference − 1. Inside the band → "undetermined (within error)". No reference → "no reference" (nothing is invented).
- **Genuine tokens only**: the mint must start with `Xs` *and* appear in CoinGecko's RWA ledger. Pools under $10k of reserves are not used for prices.

## How CoinGecko API is used

All calls are server-side, cached, and budgeted.

- `/rwas/list`, `/rwas/{id}?tokens=true` — RWA ledger, to confirm a mint is a genuine xStock
- `/onchain/search/pools` — discover candidate pools per ticker
- `/onchain/networks/solana/pools/multi/{addresses}` — pool price and reserves for all tickers in one call
- `/derivatives?rwa_ids=` — perpetual futures used as the 24/7 reference (all tickers in one paginated request: `per_page=250`, `contract_type=perpetual`)
- `/onchain/networks/solana/tokens/{mint}/pools` — all pools of one token (detail view)
- `/onchain/pools/megafilter?quote_token_preset=rwa_stock` — pools quoted in a stock token (Flow view)

Data by CoinGecko API.

## Other data sources

- Jupiter Swap API (`GET /swap/v2/order`, keyless) — sell quotes for $1k / $10k and for a whole holding. Used only to show exit cost.
- Binance public API — hourly futures candles for the BRK.Bx example on the Flow page (static JSON in `data/`).

Price and futures data are fetched together as one 120-second snapshot, so a deviation is never computed from a stale half. If CoinGecko cannot be reached or the daily call budget is used up, the last snapshot is shown with its timestamp.

## How Solana is used

The mint account of each xStock is read with `getMultipleAccounts` (`jsonParsed`). The Token-2022 `scaledUiAmountConfig` extension provides `multiplier`, `newMultiplier` and `newMultiplierEffectiveTimestamp`, so upcoming multiplier changes are visible on-chain before they take effect. The holdings view reads Token-2022 token accounts with `getTokenAccountsByOwner`. Note: the RPC `uiAmount` of a scaled-UI-amount token already includes the multiplier, so shares are computed from the raw `amount` (never multiply `uiAmount` again).
