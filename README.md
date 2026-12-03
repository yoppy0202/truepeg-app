# TruePeg (working name)

Is this tokenized stock priced right? Corrected prices for tokenized stocks on Solana, with a confidence range, and a pre-trade check.

The same tokenized stock can show different prices on different sites. Three things cause most of it, and none of them is the stock moving:

1. **Dividend / split multipliers.** xStocks are Token-2022 tokens with a `scaledUiAmountConfig` extension. One token is not one share: the onchain multiplier says how many shares one token represents. After a 10-for-1 split of NFLX the raw pool price was about $600 while the stock traded near $60.
2. **Stale reference prices.** US markets are closed most of the week, so a comparison against the underlying often uses a closing price that is hours or days old.
3. **Look-alike tokens.** Searching by name returns fake tokens (a "BRK.Bx" pool with $4.9M of liquidity priced at $0.01).

TruePeg divides each pool price by the *effective* onchain multiplier, compares it with 24/7 perpetual futures, and tells you when a gap is too small to be real. Tokens are built from CoinGecko's RWA list (issuer xStocks, Solana mint starting with `Xs`); look-alike tokens are never used.

**Reference price ± confidence.** The reference price is the median of the five most-traded perpetual futures that traded in the last 15 minutes. The confidence range is `max(0.10%, spread across those five markets) + quote age effect`. CoinGecko republishes each futures row about every 10 minutes, so the reference is up to about 10 minutes older than the live pool price (shown as *Quote age*). The quote age effect is the pool's own price move over the shortest window (5, 15 or 30 minutes) that covers the quote age, plus, if the pool's last trade was not within 5 minutes, its move over that window (all from `/pools/multi`, no extra calls).

**Which pool.** The USD pool with the most liquidity among the pools that traded in the last hour; if none traded, the one with the most liquidity (the row then reads Stale price). CoinGecko's liquidity figure can be wrong for an empty pool: the CMCSAx pool shown with $157k held about $0.06 onchain and priced the token 1,600× too high.

**Verdict.** `In line` (the gap is smaller than the confidence range, so it may not be real), `Premium` / `Discount` (outside it; the token trades above / below the reference price) or `Not comparable` (no reference, quote age effect unknown, low liquidity under $50k, or stale price: no trade in the last hour). Not comparable rows show no Premium / Discount or Without multiplier value, and a pool price 20% or more away from the reference is tagged `Unreliable pool price`.

> Not financial advice. TruePeg does not place trades, does not generate signals, and makes no claim about returns. It never says to buy, sell or wait.

## Screens

| Screen | What it shows |
|---|---|
| **Board** `/` | A summary line (counts of premium / discount / in line / not comparable, market hours, update time), then the comparable tokens: price per share (after the multiplier), reference price ± confidence, premium / discount, the gap without the multiplier, the multiplier and the next multiplier, liquidity, quote age. Not comparable tokens are in a folded section below with the reason. `Low liquidity` / `Stale price` / `Unreliable pool price` tags mark prices that should not be over-read. The first lines show a live example computed from the current data. On a phone each token is one card. |
| **Token** `/token/[ticker]` | Every pool of the token (price, liquidity, volume, trades in the last hour) and the price spread across active pools; the reference price sources and their quote ages; the multiplier now and next; Jupiter sell quotes for $1k and $10k. |
| **Flow** `/flow` | Pools paired against a stock token (meme / stock pairs): per stock token, 24h volume divided by the token's own USD liquidity (turnover vs liquidity, sortable); pools created in the last 24 hours; a 36-hour BRK.Bx example. |
| **Check a trade** `/check` | Pick a token, Sell / Buy and a USD amount. Five checks (market hours, liquidity, price freshness, next multiplier, flow through the token), each `OK` / `Caution` / `Warning` with a one-line reason and the thresholds on screen; the cost at your size from a Jupiter quote (Sell: token → USDC, Buy: USDC → token) against the reference price; and a size ladder ($1k, $10k, $100k and your amount). Each quote shows `Price impact` (against the main pool's current price per share) and `vs reference price`; the ladder ends with the largest size with price impact under 0.30%. Optionally paste an address to list the xStocks it holds and fill the form from a row. |
| **Glossary** `/glossary` | One line for every term. The same lines appear as tooltips on the other pages. |
| **How it works** `/method` | The formulas, pool choice and every threshold (the five checks, market-hours calendar). The other screens link here instead of repeating them. |

**TruePeg never asks you to connect a wallet. Paste an address; everything is read-only.**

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

All calls are server-side, cached, and budgeted. Prices and futures are fetched together as one snapshot and cached for 120 seconds, so a gap is never computed from a stale half. If CoinGecko cannot be reached or the daily call budget is used up, the last snapshot is shown with its time (nothing is invented). Check a trade makes no CoinGecko call of its own: it reads the Board snapshot and the Flow cache.

| Endpoint | Role |
|---|---|
| `/rwas/markets?issuer=xstocks-ecosystem` | The xStocks entries of the RWA list (129 at 2026-12-03; cached 24 h) |
| `/rwas/{id}?tokens=true` | Solana mint of each xStock (126 have an `Xs` mint; cached 24 h) |
| `/onchain/networks/solana/tokens/multi/{mints}?include=top_pools` | Display name and a largest pool of each mint, 30 per call (cached 6 h) |
| `/onchain/networks/solana/tokens/{mint}/pools` | All pools of a mint: used to pick the USD pool with $10k+ liquidity (cached 6 h), and in the Token view |
| `/onchain/networks/solana/pools/multi/{addresses}` | Price, liquidity, trade counts and price changes (m5/m15/m30/h1) of the main pool of every token, 30 per call |
| `/derivatives?rwa_ids=…&contract_type=perpetual&per_page=250` | Perpetual futures for all tokens, paginated (about 7 pages). Used as the 24/7 reference |
| `/onchain/pools/megafilter?quote_token_preset=rwa_stock` | Pools paired against a stock token (Flow view; 5 pages, cached 5 min) |

A Board refresh costs about 8 calls (1 pool call + about 7 futures pages) per 120 seconds. Discovering tokens from the RWA list costs about 230 calls on first load (1 + 129 + 5 + about 84 pool lists), then is cached for 6–24 hours.

Data by CoinGecko API.

## How Solana is used

- **Multiplier from the chain.** The mint account of each xStock is read with `getMultipleAccounts` (`jsonParsed`). The Token-2022 `scaledUiAmountConfig` extension gives `multiplier`, `newMultiplier` and `newMultiplierEffectiveTimestamp`. The effective multiplier is `newMultiplier` once its timestamp has passed, otherwise `multiplier`. A next multiplier is shown when the timestamp is in the future and the value differs, so upcoming changes are visible onchain before they take effect.
- **Holdings of an address.** Check a trade reads Token-2022 token accounts with `getTokenAccountsByOwner`. For a scaled-UI-amount token the RPC `uiAmount` already includes the multiplier, so the displayed balance is computed from the raw `amount` (`amount ÷ 10^decimals × effective multiplier`); `uiAmount` is never multiplied again.
- **No wallet connection.** TruePeg never asks you to connect a wallet. Paste an address; everything is read-only. The app has no wallet dependency and never asks for a signature or a transaction.

## Other data sources

- **Jupiter Swap API** (`GET https://api.jup.ag/swap/v2/order`, keyless): quotes for Check a trade and the Token view. Calls are serialized with a 2.2-second gap (under 0.5 requests per second) and the same (token, side, amount) is cached for 60 seconds.
- **Binance public API**: hourly futures candles for the BRK.Bx example on the Flow page (static JSON in `data/`).

## Limits and cautions

- **Futures are not the spot fair price of a stock.** A perpetual future carries its own basis, funding and venue differences; venues commonly differ by 0.15–0.20%. That is why the reference comes with a confidence range, and why a gap inside it is shown as `In line`. The quote age effect uses the pool's own moves, so it cannot see the futures moving while a pool is idle; such rows can read `Premium` / `Discount` with an effect of 0.
- **Pool prices are last-trade prices.** A pool with low liquidity (under $50k) or with no trades in the last hour can be far from where a fill would happen. Such rows are tagged `Low liquidity` / `Stale price` and read `Not comparable`.
- **Price impact is not the pool's premium or discount.** It compares the quote with the pool's current price; `vs reference price` compares it with the futures reference. Both are shown so size effects and pool gaps are not mixed up.
- **Jupiter quotes are reference values** at the moment of the request, not guaranteed fills. Large sizes can return no route ("No route at this size").
- **The 15-minute window around a multiplier change is TruePeg's choice.** xStocks' documentation advises pausing around an activation time for a brief window but gives no length.
- **US market hours** follow NYSE's official holiday and early-close calendar, checked through 2027-12-31. Nasdaq's extended hours on early-close days are unconfirmed.
- **Public RPC and API limits.** The default Solana RPC is rate-limited; set `SOLANA_RPC_URL` for anything beyond a demo.
- Not financial advice; no trading signals.

## Project layout

```
app/            Next.js App Router pages and API routes (server-side data access)
lib/            coingecko (cache, budget), solana, universe, reference, band, fairvalue, snapshot, board, detail, flow, jupiter, checks, check, glossary
tests/          vitest unit tests (fixed data from real measurements)
data/           static BRK.Bx 36-hour example
```
