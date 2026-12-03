# TruePeg (working name)

Corrected, error-banded fair value for tokenized stocks on Solana.

The same tokenized stock can show different prices on different sites. Three things cause most of it, and none of them is the stock moving:

1. **Dividend / split multipliers.** xStocks are Token-2022 tokens with a `scaledUiAmountConfig` extension. One token is not one share: the on-chain multiplier says how many shares one token represents. After a 10-for-1 split of NFLX the raw pool price was about $600 while the stock traded near $60.
2. **Stale reference prices.** US markets are closed most of the week, so a comparison against the underlying often uses a closing price that is hours or days old.
3. **Look-alike tokens.** Searching by name returns fake tokens (a "BRK.Bx" pool with $4.9M of liquidity priced at $0.01).

TruePeg divides each pool price by the *effective* on-chain multiplier, compares it with 24/7 perpetual futures, and shows an error band. A deviation inside the band is reported as "undetermined", not as a signal. Only genuine xStocks mints are used (mint starts with `Xs` **and** is listed in CoinGecko's RWA ledger).

> Not investment advice. TruePeg does not place trades, does not generate signals, and makes no claim about returns.

## Screens

| Screen | What it shows |
|---|---|
| **Board** `/` | All tracked xStocks: per-share price (after the multiplier), futures reference ± error band, deviation (or "undetermined"), the deviation *before* correction, the multiplier and any scheduled change, pool reserves, US market state. `thin` / `stale` tags mark prices that should not be over-read. The intro line shows a live example computed from the current data. |
| **Token** `/token/[ticker]` | Every pool of the token (price, reserves, volume, trades in the last hour) and the spread between pools; the futures used as the reference and their ages; the multiplier now and next; Jupiter sell quotes for $1k and $10k. |
| **Flow** `/flow` | Pools quoted in a stock token (meme / stock pairs): per stock token, 24h volume ÷ the reserves of its own USD pool; pools created in the last 24 hours; a 36-hour BRK.Bx example. |
| **My holdings** `/holdings` | Paste an address (TruePeg never asks you to connect a wallet; everything is read-only): raw amount, multiplier, shares, corrected value, value at the reference, and a sell quote. If the whole position cannot be quoted, the largest of $100k / $10k / $1k that can be quoted is shown. |

Screenshots: `docs/screenshots/` (to be added before submission).

## Setup

Requires Node.js 20+.

```bash
npm install
cp .env.example .env.local   # then fill in COINGECKO_API_KEY
npm run dev                  # http://localhost:3000
npm test                     # unit tests (vitest)
npm run build && npm start   # production build
```

Environment variables are read on the server only and are never sent to the browser:

| Name | Purpose |
|---|---|
| `COINGECKO_API_KEY` | CoinGecko Pro API key (sent as the `x-cg-pro-api-key` header) |
| `SOLANA_RPC_URL` | Solana RPC endpoint. Defaults to the public endpoint (rate-limited) |
| `CG_DAILY_LIMIT` | Optional. Max CoinGecko calls per UTC day. Default 3,000 in development and 12,000 in production |

`.env.local` is git-ignored; only `.env.example` (no values) is committed.

## How CoinGecko API is used

All calls are server-side, cached, and budgeted. Prices and futures are fetched together as one snapshot and cached for 120 seconds, so a deviation is never computed from a stale half. If CoinGecko cannot be reached or the daily call budget is used up, the last snapshot is shown with its timestamp (nothing is invented).

| Endpoint | Role |
|---|---|
| `/rwas/list`, `/rwas/{id}?tokens=true` | RWA ledger: which Solana mint is the genuine token of each stock (cached 6 h) |
| `/onchain/search/pools` | Discover candidate pools per ticker (cached 6 h) |
| `/onchain/networks/solana/pools/multi/{addresses}` | Price, reserves and trade counts of the main pool of every ticker, in one call |
| `/derivatives?rwa_ids=…&contract_type=perpetual&per_page=250` | Perpetual futures for all tickers, paginated (5 pages for 19 tickers). Used as the 24/7 reference |
| `/onchain/networks/solana/tokens/{mint}/pools` | All pools of one token (Token view) |
| `/onchain/pools/megafilter?quote_token_preset=rwa_stock` | Pools quoted in a stock token (Flow view; 5 pages, cached 5 min) |

A full Board refresh costs 6 calls (1 pool call + 5 futures pages) per 120 seconds, plus a one-off 39 calls for ticker discovery every 6 hours.

Data by CoinGecko API.

## How Solana is used

- **Multiplier from the chain.** The mint account of each xStock is read with `getMultipleAccounts` (`jsonParsed`). The Token-2022 `scaledUiAmountConfig` extension gives `multiplier`, `newMultiplier` and `newMultiplierEffectiveTimestamp`. The effective multiplier is `newMultiplier` once its timestamp has passed, otherwise `multiplier`. A change is "scheduled" when the timestamp is in the future and the value differs, so upcoming changes are visible on-chain before they take effect.
- **Wallet holdings.** The holdings view reads Token-2022 token accounts with `getTokenAccountsByOwner`. For a scaled-UI-amount token the RPC `uiAmount` already includes the multiplier, so shares are computed from the raw `amount` (`amount ÷ 10^decimals × effective multiplier`); `uiAmount` is never multiplied again.
- **No wallet connection.** TruePeg never asks you to connect a wallet. Paste an address; everything is read-only. The app has no wallet-adapter dependency and never asks for a signature or a transaction.

## Other data sources

- **Jupiter Swap API** (`GET https://api.jup.ag/swap/v2/order`, keyless): sell quotes, used only to show exit cost.
- **Binance public API**: hourly futures candles for the BRK.Bx example on the Flow page (static JSON in `data/`).

## Limits and cautions

- **Futures are not the spot fair value.** A perpetual future carries its own basis, funding and venue differences; venues commonly differ by 15–20 bps. That is why the reference comes with an error band (min–max of the top 5 markets, at least ±10 bps) and why a deviation inside the band is shown as "undetermined".
- **Pool prices are last-trade prices.** A thin pool (reserves under $50k) or a pool with no trades in the last hour can be far from where a fill would happen. Such rows are tagged `thin` / `stale` and are not highlighted.
- **Jupiter quotes are reference values** at the moment of the request, not guaranteed fills. Large sizes can return no route ("insufficient liquidity").
- **US market state** follows NYSE's official holiday and early-close calendar, checked through 2027-12-31. Nasdaq's extended hours on early-close days are unconfirmed.
- **Public RPC and API limits.** The default Solana RPC is rate-limited; set `SOLANA_RPC_URL` for anything beyond a demo.
- Not investment advice; no trading signals.

## Project layout

```
app/            Next.js App Router pages and API routes (server-side data access)
lib/            coingecko (cache, budget), solana, universe, reference, fairvalue, snapshot, board, detail, flow, holdings, jupiter
tests/          vitest unit tests (fixed data from real measurements)
data/           static BRK.Bx 36-hour example
```
