# TruePeg

**Is that premium real?** Most trackers show you the gap between a tokenized stock on Solana and the real share. TruePeg checks whether you can trust that gap: it compares the pool with 24/7 futures at the same moment, waits until a gap has lasted 10 minutes before calling it a premium or discount, and shows how much you can actually trade at that price.

- Live demo: https://truepeg.onrender.com
- Demo video: https://youtu.be/Pg1rcK2YmM0
- Track: Long Tail — Trading & Financial Markets (Superteam × CoinGecko hackathon, Solana)
- Source: https://github.com/yoppy0202/truepeg-app · Data by [CoinGecko API](https://www.coingecko.com/en/api)

![TruePeg Board: tokenized stocks against the futures reference, with a confidence range](docs/screens/board.png)

*The Board, from the live site (2026-12-13 03:17 UTC, Saturday 22:17 in New York: outside regular and extended hours). The small figure to the right of each bar is that row's confidence range (for example ±0.63%).*

## What makes it different

A premium on a tokenized stock is easy to misread. Three things fool most comparisons, and none of them is the stock moving. TruePeg is built around them:

1. **The time lag.** The futures reference is about 10 minutes old, so comparing it with the pool price *now* turns a gap that closes in minutes into a "premium". TruePeg compares both at the same moment and calls a gap a premium or discount only after it has lasted 10 minutes.
2. **The apparent liquidity.** TSLAx reported $1.9M of liquidity on 2026-12-09, but moving the price 1% took about $25k. TruePeg computes the cost of a swap from the pool's own state instead of the constant-product (x·y=k) guess.
3. **The multiplier.** One token is not always one share: dividends and splits change the onchain multiplier. Ignore it and STRCx looks 10.9% above the stock (2026-12-03); corrected, the gap is about +0.02%. Correcting for the multiplier is necessary, but it is the easy part.

**What TruePeg will not do.** It does not call a premium from a single reading, from a pool with no recent trades, from a pool whose reported liquidity is not there onchain, or from a look-alike token. Those rows say "Not comparable" and give the reason.

TruePeg never says to buy, sell or wait, never asks you to connect a wallet, and never uses look-alike tokens (a name search returns fakes, such as a "BRK.Bx" pool with $4.9M of liquidity priced at $0.01).

## Screenshots

All four are the live site (https://truepeg.onrender.com), English, Dark, 1280 px wide, real data.

![Token page: GLDx](docs/screens/token.png)

*Token page (GLDx): the prices right now, the gap to the reference over time, and the pools. Captured 2026-12-13 03:17 UTC; the record is about 35 minutes old (the server restarted at 02:37 UTC) and holds one brief move, shorter than 10 minutes, so it was not called a premium or discount.*

![Check a trade: TSLAx, sell $10,000](docs/screens/check.png)

*Check a trade (sell $10,000 of TSLAx; no address entered): five checks, the cost at that size, and a size ladder. Captured 2026-12-13 03:15 UTC.*

![How it works: three ways a premium can fool you](docs/screens/method.png)

*How it works: the three ways a premium can fool you, with dated examples. Captured 2026-12-13 04:45 UTC.*

## How it decides

**Reference price ± confidence.** The reference price is the median of the 5 most-traded perpetual futures that traded in the last 15 minutes. The confidence range is `max(0.20%, spread across those 5 markets) + time-match uncertainty`. Futures on different venues differ by up to about 0.2%, and futures are not the spot price. The range never goes below 0.20%. CoinGecko republishes each futures row about every 10 minutes, so the reference is up to about 10 minutes older than the live pool price (shown as *Quote age*). The time-match uncertainty is how far the pool price moved between the price samples on either side of the reference time (see *Compared at the same time*). The old "quote age effect" estimate (from the pool's m5 / m15 / m30 price changes) is gone. If the range exceeds 3%, the row is Not comparable (`fast market: prices are moving too quickly to compare`).

**Compared at the same time.** The reference is about 10 minutes old, so TruePeg does not compare it with the pool price now. It keeps the last 30 minutes of each pool's price per share in memory (one sample per refresh) and compares the reference with the pool price at the reference time (now minus the quote age): interpolated between the two samples around it, or the nearest sample within 3 minutes. The shown gap (*vs reference*) is that same-time gap. A Pool quote or routed quote is a value from now, so it is moved back to the reference time by the same ratio (Sell × pool price at the reference time ÷ pool price when the quote was computed; Buy and the midpoint the same way); the pool's own movement since then (a stock that moves 3% in ten minutes drags the token with it) is not counted as a gap. The Board and the token page say `Compared at HH:MM UTC, the time of the latest futures reference (N min ago).` With no history (the first 10 to 15 minutes after a restart, or a gap in fetching) a row is Not comparable with `Warming up: comparing like-for-like needs about 10 minutes of price history.` TruePeg does not fall back to comparing with the pool price now. The history lives in the server's memory, so it is empty after every restart (a free Render instance restarts after 15 minutes idle; `/api/warm` keeps it filled).

**Only a lasting gap is called a premium or discount (Watching).** Even compared at the same time, one outside-the-band reading cannot tell a lasting gap from the normal lag (futures move first, the pool catches up a few minutes later). TruePeg keeps each token's same-time results in memory (last 24 hours, up to 600 points per token, cleared on restart) and shows **Premium / Discount only when the gap has stayed outside the band, in the same direction, for 10 minutes or more of reference time** (at least two readings 10 minutes apart, none back inside the band in between; `SUSTAIN_SEC` in `lib/params.ts`). Until then the row is **Watching** (neutral chip, `Outside the band since HH:MM UTC (N min). Shown as a premium or discount once it has lasted 10 minutes.`). Premium / Discount rows show how long they have lasted (`for 25 min`). One reading back inside the band restarts the count; so does a change of direction. After a restart the count starts from zero, so `since` can be later than the real start (the note says `since TruePeg last restarted` when the first reading is within 15 minutes of the start). If the main pool changes (for example overnight to another DEX), that token's price history and readings are dropped and the row says Warming up again. The Board has a **Watching** filter; Watching rows are not counted as In line, Premium or Discount.

**Deviation over time (token page), episodes and the Board's statistics.** The readings above are kept for 24 hours in memory only (nothing is written to a file or sent anywhere; cleared on restart, and when a token's main pool changes its record starts again). The token page draws them: time (UTC; 2h / 6h / 24h) against the gap to the reference price on an axis fixed at ±1.0% (widened to ±2%, ±5% or ±10% only when a value goes beyond), with the confidence band, a grey area between the Pool quote's Buy (solid top edge) and Sell (dashed bottom edge) joined only between readings where one was computed (not across gaps over 20 minutes or Not comparable stretches; a pool with no Pool quote shows the pool price's same-time gap as a line), the latest Buy and Sell written at the right end, tinted background and a label only for a premium or discount that lasted 10+ minutes, and hatching for time that could not be compared. One sentence above the chart sums up the period ("Last 6 hours: outside the band for 10+ minutes once (Premium, 1h 30m). 2 brief moves are not used for the verdict."). Hover, tap or ← → read the values; a table sits under the chart; the list of premiums and discounts that lasted 10+ minutes (newest first, up to 10) is under it, with brief moves folded below. The top of the page reads as one sentence, a three-row table (reference, sell in this pool, buy in this pool) and a small labelled scale. The Board has a 2-hour sparkline (132px, band and line only, up to 24 points) and the Within band bar (band = reference ± confidence, thick line = sell-to-buy price in this pool, small dot = last trade; the routed quote's dashed line is no longer drawn there) in the Within band column, and a bar, "Episodes in the last 24 hours", with a breakdown by market state (Regular hours / Pre-market and After hours / Closed) and direction. Counting rules: only episodes that lasted 10+ minutes count (shorter ones are counted as brief); an ongoing episode is left out of "time back inside the band" and shown as ongoing; an episode already under way when the record began shows "at least" and is left out of the median; with fewer than 3 finished episodes no median is shown. Past episodes, not a forecast. `/api/board` carries `episodes`, `episodeStats` and each row's `spark`; `/api/token/[ticker]` carries `history` (points, episodes, stats). No new external calls.

**Which pool.** The USD pool with the most liquidity among the pools that traded in the last hour; if none traded, the one with the most liquidity (the row then reads Stale price). For pools with few trades, the price field can be stale: a pool whose last trade was more than 30 minutes ago, or with fewer than 5 trades in the last hour, is marked Stale price and is not judged.

**Liquidity, checked onchain.** Liquidity figures can lag for empty concentrated-liquidity pools. TruePeg reads the pool's token accounts onchain (Token and Token-2022, through Solana RPC, cached for 10 minutes) and values them as the xStock amount × the pool price plus the other side (stablecoins at $1). A verified figure is marked `onchain` and the displayed figure stays in the tooltip. If the onchain value is under 10% of the displayed figure the pool is marked `Empty pool` and the row is Not comparable. If the accounts cannot be read the figure stays as displayed and is marked `unverified`; nothing is estimated. Right after the server starts the Board does not wait for this check: rows show the displayed figure marked `verifying…` and are judged by the usual rules, then switch to `onchain` (or `Empty pool`) once the accounts are read, usually within about two minutes.

**Quote check.** **Premium means you could sell above the reference price; Discount means you could buy below it** (by more than the confidence range). That is decided by what a $1,000 Sell or Buy would get, never by the midpoint of Sell and Buy (a pool with a 1% fee can sit anywhere within 1% of the market without anyone profiting) and never by the last trade alone. The pool's last trade (actual onchain fills) and a routed quote (not a guaranteed fill) are separate evidence. When a row is outside the confidence range, TruePeg checks it in the background against a $1,000 Jupiter quote (Sell and Buy, price per share after the multiplier; RFQ market-maker routes are excluded with `excludeRouters=jupiterz`). The table below is used when no Pool quote can be computed (below it, the Pool quote table for Raydium CLMM pools). The verdict never rewrites an outside-band pool price to `In line`:

| Pool price (last trade) | Routed quote | Verdict | % on the board |
|---|---|---|---|
| inside the range | (not fetched) | In line | gap at the pool price |
| outside | Sell above the reference range | Premium (`quote-checked`) | Sell against the reference |
| outside | Buy below the reference range | Discount (`quote-checked`) | Buy against the reference |
| outside | neither | `Pool and quote differ` | both: Pool −8.2% · Quote −0.3% |
| outside | not available | Not comparable (quote unavailable) | none |
| outside | waiting in the queue | Checking quote… (last result if any) | dimmed |

For `Pool and quote differ` the note reads: "The onchain pool trades N% from the reference; a routed quote does not. A quote is not a guaranteed fill." The token page and Check a trade show where each quote was routed (`via …`, from the router and `routePlan` labels) and, when the route has none of the listed pools' DEXes, "This quote does not route through the pools listed below.". The "does not route through" sentence is shown only when every route label is in the label → DEX table in `lib/quoteSource.ts` (labels seen in real responses: Whirlpool = Orca, Raydium CLMM, Meteora DLMM = Meteora, Byreal, Hadron, Manifest, PancakeSwap, and proprietary AMMs without a listed pool such as HumidiFi and ZeroFi) and none of them is a DEX of a listed pool; an unknown label (for example Riptide) hides it. If the routed Sell is above the reference range (or the Buy below it), the verdict is Premium (Discount), marked `quote-checked`, and the % shown is that Sell (Buy) against the reference (the pool-price gap stays on the token page). If the quotes cannot be had (no route, busy, limit), the row is Not comparable (`quote unavailable: could not confirm the pool price`) and no % is shown (the pool price stays on the token page); it returns to a normal verdict once a quote is had. Rows outside the range wait in a queue and are checked one at a time (Sell and Buy), largest liquidity first, with no per-refresh row limit (the limits are the background rate, a user's Check a trade going first, the global per-minute and per-day limits); a row whose turn has not come shows `Checking quote…`, and `quote unavailable` appears only after a quote was actually tried and failed twice (retried once after a minute). Results cached for 15 minutes (successes and no-route only; failures are retried). While a row is being re-checked, or a re-check fails, its last result keeps showing with its age (`quote-checked 6 min ago`) for up to 60 minutes; only a row with no earlier result shows `Checking quote…`. Background: at most 8 background quotes per minute, and a user's Check a trade always goes first. Rows fill in after the first response (`checking…`).

**Reference may be lagging.** The futures reference is about 10 minutes old. When at least 3 tokens are quote-checked as Premium (or at least 3 as Discount) in the same refresh, a small `Reference may be lagging` note is added beside those verdicts, with one line above the table giving the reference's age. A market-wide move can look like a gap until the reference catches up. It is a note only; verdicts, percentages and ranges are unchanged.

**Verdict.** `In line` (the gap is smaller than the confidence range, so it may not be real), `Premium` / `Discount` (outside it: you could sell above / buy below the reference price) or `Not comparable` (no reference, warming up (no price history yet), fast market (confidence range over 3%), low liquidity under $50k, an empty pool, or stale price: last trade more than 30 minutes ago, or fewer than 5 trades in the last hour). Not comparable rows show no Premium / Discount or Without multiplier value, and a pool price 20% or more away from the reference is tagged `Unreliable pool price`.

> Not financial advice. TruePeg does not place trades, does not generate signals, and makes no claim about returns. It never says to buy, sell or wait.

## Screens

| Screen | What it shows |
|---|---|
| **Board** `/` | A summary line (counts of premium / discount / in line / not comparable, market hours, update time), then the comparable tokens: price per share (after the multiplier), reference price ± confidence, premium / discount, the gap without the multiplier, the multiplier and the next multiplier, liquidity, quote age. Not comparable tokens are in a folded section below with the reason. `Low liquidity` / `Stale price` / `Empty pool` / `Unreliable pool price` tags mark prices that should not be over-read. The first lines show a live example computed from the current data. On a phone each token is one card. |
| **Token** `/token/[ticker]` | Every pool of the token (price, liquidity with its onchain check, volume, trades in the last hour) and the price spread across active pools; the reference price sources and their quote ages; the multiplier now and next; Jupiter sell quotes for $1k and $10k. |
| **Flow** `/flow` | Pools paired against a stock token (meme / stock pairs): per stock token, 24h volume divided by the token's own USD liquidity (turnover vs liquidity, sortable); pools created in the last 24 hours; a 36-hour BRK.Bx example. |
| **Check a trade** `/check` | Pick a token, Sell / Buy and a USD amount. Five checks (market hours, liquidity, price freshness, next multiplier, flow through the token), each `OK` / `Caution` / `Warning` with a one-line reason; the cost at your size from a Jupiter quote (Sell: token → USDC, Buy: USDC → token); and a size ladder ($1k, $10k, $100k and your amount). Each quote shows `Price impact` (against the main pool's current price per share) and `vs reference price`; the ladder ends with the largest size with price impact under 0.30%. Optionally paste an address to list the xStocks it holds and fill the form from a row. |
| **Glossary** `/glossary` | One line for every term. The same lines appear as tooltips on the other pages. |
| **How it works** `/method` | The formulas, pool choice, onchain liquidity check and every threshold (the five checks, market-hours calendar). The other screens link here instead of repeating them. |

**TruePeg never asks you to connect a wallet. Paste an address; everything is read-only.**

### The five checks

| Check | OK | Caution | Warning |
|---|---|---|---|
| Market hours | Market open | Pre-market / After hours | Outside regular and extended hours (with the time until the regular session) |
| Liquidity (main pool) | $500,000 or more | $50,000 or more | under $50,000 |
| Price freshness (last trade) | within 5 minutes | within 1 hour | over 1 hour |
| Next multiplier | none | activates within 24 hours | within 15 minutes before or after its activation time |
| Flow through this token (turnover vs liquidity) | under 1× | 1× or more | 10× or more |

xStocks' documentation advises pausing around a multiplier activation but gives no length; 15 minutes is TruePeg's choice.

## Setup

Requires Node.js 20+.

```bash
git clone https://github.com/yoppy0202/truepeg-app.git
cd truepeg-app
cp .env.example .env.local   # then fill in COINGECKO_API_KEY (a CoinGecko Pro API key)
npm ci && npm run dev        # http://localhost:3000
npm test                     # 625 unit tests (vitest, 47 files)
npm run build && npm start   # production build (then: npm run check:bundle)
```

`.env.example` lists `COINGECKO_API_KEY` (required; the file holds no value) and `SOLANA_RPC_URL` (the public endpoint by default), plus commented-out optional settings for a hosted deployment (`SITE_URL`, `CLIENT_IP_HEADER`, `TRUSTED_PROXY_HOPS`).

Environment variables are read on the server only and are never sent to the browser:

| Name | Purpose |
|---|---|
| `COINGECKO_API_KEY` | CoinGecko Pro API key (sent as the `x-cg-pro-api-key` header). Required |
| `SOLANA_RPC_URL` | Solana RPC endpoint. Defaults to the public endpoint (rate-limited) |
| `CG_DAILY_LIMIT` | Optional. Max CoinGecko calls per UTC day. Default 3,000 in development and 6,000 in production |
| `SITE_URL` | Public URL of the site (`https://truepeg.onrender.com` in `render.yaml`). The base for the absolute OGP image URL (`metadataBase`); read at build time, not a secret. If unset, the build prints a `metadataBase` warning and the image URL points at localhost |
| `CLIENT_IP_HEADER` | Optional. On Render set `cf-connecting-ip`: the header that carries the visitor address (Render sits behind Cloudflare, per community reports; not in the official docs and not yet confirmed on a real deployment). Do not set it anywhere else: where requests can reach the app without passing through Cloudflare, a visitor can forge this header |
| `TRUSTED_PROXY_HOPS` | Optional. How many proxies in front of the app append to `X-Forwarded-For` (default 1). Rate limits use the client address that the last trusted proxy appended, never a value the visitor sent |
| `NODE_VERSION` | Render only (set in `render.yaml`, value `20`). Not read by the app |
| `COINGECKO_BASE_URL`, `JUPITER_BASE_URL`, `NEXT_DIST_DIR` | Development only: overrides used to check how the screens look when a service is down, and to build into another folder. **Do not set them in production** |

**Variables to put into Render (names only; values go in the dashboard, never in the repository):** `COINGECKO_API_KEY` (required), `SOLANA_RPC_URL` (required; a provider URL, the key is inside it), `CLIENT_IP_HEADER` (`cf-connecting-ip` on Render), `CG_DAILY_LIMIT` (optional; default 6,000), `NODE_VERSION` (already in `render.yaml`). `TRUSTED_PROXY_HOPS` is optional (default 1) and only matters when `CLIENT_IP_HEADER` is not set. `render.yaml` lists the first four with `sync: false`; a test checks that it carries no values.

`.env.local` is git-ignored; only `.env.example` (no values) is committed. The fonts (Inter) are bundled at build time, so the running app makes no request to a font service.

## How CoinGecko API is used

All calls are server-side, cached, and budgeted. Prices and futures are fetched together as one snapshot and cached for 120 seconds, so a gap is never computed from a stale half. If CoinGecko cannot be reached or the daily call budget is used up, the last snapshot is shown with its time (nothing is invented). Check a trade makes no CoinGecko call of its own: it reads the Board snapshot and the Flow cache.

| Endpoint | Role | How often |
|---|---|---|
| `/rwas/markets?issuer=xstocks-ecosystem` | The xStocks entries of the RWA list (129 at 2026-12-03) | once per 24 h |
| `/rwas/{id}?tokens=true` | Solana mint of each xStock (126 have an `Xs` mint) | once per token per 24 h (about 129) |
| `/onchain/networks/solana/tokens/multi/{mints}?include=top_pools` | Display name and a largest pool of each mint, 30 per call | once per 6 h (about 5 calls) |
| `/onchain/networks/solana/tokens/{mint}/pools` | All pools of a mint: used to pick the USD pool that traded in the last hour, and in the Token view | once per token per 6 h (about 84), and per Token view (cached 2 min) |
| `/onchain/networks/solana/pools/multi/{addresses}` | Price, liquidity, trade counts and price changes (m5/m15/m30/h1) of the main pool of every token, 30 per call | every 120 s while the Board is open (about 2 calls) |
| `/derivatives?rwa_ids=…&contract_type=perpetual&per_page=250` | Perpetual futures for all tokens, paginated. Used as the 24/7 reference | every 120 s (about 6–7 pages) |
| `/onchain/pools/megafilter?quote_token_preset=rwa_stock` | Pools paired against a stock token (Flow view; 5 pages) | cached 5 min |

A Board refresh costs about 8 calls per 120 seconds. Discovering tokens from the RWA list costs about 230 calls on first load, then is cached for 6–24 hours. With nobody viewing, a monitor calling `/api/warm` keeps the daily total near 3,400 calls; the cap (`CG_DAILY_LIMIT`, 6,000 a day in production) stops calls and shows the last snapshot instead.

**Endless pages are guarded.** The `/derivatives` list is paginated. TruePeg stops when a page repeats rows it has already seen (some responses ignore the page number), never reads more than 12 pages, and never makes more than 25 CoinGecko calls in one refresh. After a failure it waits longer each time (1, 2, 5, then 15 minutes) and keeps showing the last good snapshot with its time.

Data by CoinGecko API.

## How Solana is used

In short: TruePeg reads Solana accounts through RPC (pool vault balances, Token-2022 multipliers, Raydium CLMM pool state and tick arrays), does its own concentrated-liquidity swap arithmetic, and takes route quotes from Jupiter. It is read-only: it never signs and never sends a transaction, and it has no wallet dependency.

- **Multiplier from the chain.** The mint account of each xStock is read with `getMultipleAccounts` (`jsonParsed`, one call for all tokens, cached 5 minutes). The Token-2022 `scaledUiAmountConfig` extension gives `multiplier`, `newMultiplier` and `newMultiplierEffectiveTimestamp`. The effective multiplier is `newMultiplier` once its timestamp has passed, otherwise `multiplier`. A next multiplier is shown when the timestamp is in the future and the value differs, so upcoming changes are visible onchain before they take effect.
- **Holdings of an address.** Check a trade reads Token-2022 token accounts with `getTokenAccountsByOwner`. For a scaled-UI-amount token the RPC `uiAmount` already includes the multiplier, so the displayed balance is computed from the raw `amount` (`amount ÷ 10^decimals × effective multiplier`); `uiAmount` is never multiplied again.
- **Pool balances.** For each main pool (and each pool of $10k+ shown on a Token page) TruePeg finds the pool's vault accounts once with `getTokenAccountsByOwner` (Token and Token-2022 program, 2 calls per pool; about 70 calls for the 35 main pools, repeated every 6 hours), remembers their addresses, and from then on reads all vaults together with `getMultipleAccounts` (100 per call; 1 call per refresh, cached 10 minutes). This works where the pool account itself owns its token accounts (Orca Whirlpool, Raydium CLMM, Meteora DLMM, Byreal, PancakeSwap v3). It does not work for Meteora DAMM v2, Manifest or FluxBeam, whose pools are shown as `unverified`.
- **Pool quote: a swap computed from pool state (Raydium CLMM only).** For a row outside the confidence range, and when a token page or Check a trade is opened, TruePeg reads the pool account, its `AmmConfig` (fee tier), the two mints, the tick-array bitmap extension account and the tick arrays around the current price with `getMultipleAccounts` (base64, read-only), and computes what a $1,000 Sell and Buy would receive. The arithmetic is integer (BigInt, no SDK) with the same formulas and rounding directions as the Raydium CLMM program (`tick_math`, `sqrt_price_math`, `swap_math`, `liquidity_math`, `swap_internal`). A missing tick array is never assumed to be empty: the pool's `tick_array_bitmap` and the bitmap-extension account say whether it is initialized, and if that cannot be established, or the token has a Token-2022 `TransferFeeConfig`, or a crossed tick holds limit orders, the Pool quote is unavailable and no value is made up. Pools of other DEXes show "Pool quote unavailable for this DEX". Cost: the list computes only rows outside the range, one at a time, cached 10 minutes; opened pages cache 2 minutes; reads are capped at 20 a minute and 1,500 a day (`GLOBAL_LIMITS.poolQuoteRpc`), a separate budget from Jupiter; a warm compute is 1 read (about 75 KB), a cold one 2–3 reads (about 150 KB); the counts and failure kinds are in `/api/health` and `/api/budget` (`poolQuote`). Stock tokens carry issuer controls (Token-2022 Pausable and TransferHook), so a quantity that passes in the calculation may not trade for real. **Verdict from a Pool quote** (when the pool price is outside the range): Sell above the reference range → Premium (`onchain`, % = Sell against the reference); Buy below the reference range → Discount (`onchain`, % = Buy); neither (the reference sits between Sell and Buy, or near) → In line, shown as `Sell −0.35% / Buy +1.74%` with "The reference sits between this pool's sell and buy prices (pool fee 1.00%)."; `Pool and quote differ` is not used for a row with a Pool quote. A routed quote whose same side is inside the range adds "A routed quote is closer to the reference (not guaranteed)."
- **Addresses are not stored.** Addresses you paste are used for one read and are not stored. The address is sent in the body of a POST (never in a URL, so it does not reach access logs), is not cached, and is not logged.
- **No wallet connection.** TruePeg never asks you to connect a wallet. Paste an address; everything is read-only. The app has no wallet dependency and never asks for a signature or a transaction.

## Other data sources

- **Jupiter Swap API** (`GET https://api.jup.ag/swap/v2/order`, keyless): quotes for Check a trade and the Token view. Calls are serialized with a 2.2-second gap (under 0.5 requests per second) and the same (token, side, amount) is cached for 60 seconds.
- **Binance public API**: hourly futures candles for the BRK.Bx example on the Flow page (static JSON in `data/`).

## Running in production

Run it as **one long-lived Node process** (`next build` then `next start`), for example one Render Web Service (`render.yaml`). Do not run it on a serverless platform:

- The 120-second snapshot cache, the daily CoinGecko call counter and the 10-minute onchain-balance cache all live in the process's memory. With one function instance per request they are not shared, so calls multiply and the daily limit stops working.
- Finding the vaults of every pool takes about 1–2 minutes on a cold start with a public RPC (about 20 seconds with a provider RPC, measured 2026-12-04), longer than a typical function time limit on the public RPC. (The Board does not wait for it: the first response came back in about 20 seconds with every row marked `verifying…`.)
- Keep the instance count at 1 for the same reason.

**Keeping it warm.** `render.yaml` sets the `starter` plan (paid) for the judging period only (until 2026-12-22); it goes back to `free` afterwards. A free Render plan stops after 15 minutes without requests, and the in-memory caches are lost with it. On a free plan, call `GET /api/warm` every few minutes from an external monitor or cron: it refreshes the snapshot only when the last one is 300 seconds old or more (otherwise it calls nothing and returns `{"refreshed":false}`), and it keeps a free instance awake. A paid plan does not need it. While someone views the Board the snapshot is refreshed every 120 seconds as before.

Set `SOLANA_RPC_URL` to a provider endpoint (the public endpoint is rate-limited) and keep the key in the host's environment variables only. `GET /api/health` returns the uptime, the time of the last snapshot, today's CoinGecko call count and limit, the last successful RPC time, the start time, and the state of the futures (reference price) fetch: last success, consecutive failures, the kind of the last failure (for example `http 502`, `network`, `page limit`) and when the next retry is due. **The counters (today's call count, RPC calls) live in memory, so they return to 0 whenever the server restarts; compare them with `startedAt`.** It calls neither CoinGecko nor Solana, so it is safe for health checks and uptime monitors. It never returns keys or URLs.

**CoinGecko budget.** `CG_DAILY_LIMIT` defaults to 6,000 calls per UTC day in production. The author's key is shared with a separate recording job that uses about 10,000 calls a day (planned to stop after the submission on 2026-12-15), so with a 500,000-call monthly plan the cap keeps this app to at most about 162,000 calls for the rest of December (6,000 × 27 days); with development use and that job the estimate is about 340,000, inside the plan. Measured cost (2026-12-04): one snapshot refresh is 10 calls; discovering tokens on a cold start is about 228 calls, then about 490 a day (the 6-hour and 24-hour caches). With nobody viewing and a monitor calling `/api/warm` every minute, a refresh happens about every 5 minutes: about 2,900 + 490 ≈ 3,400 calls a day at most (pinging less often gives fewer refreshes: a refresh needs a snapshot at least 300 seconds old). With nobody requesting at all, it costs nothing. Solana RPC at the same rate: about 430 calls a day for balances and multipliers, plus about 70 for vault discovery every 6 hours.

## Security and operation

**What to set when you publish.** On the host (Render: Environment), set `COINGECKO_API_KEY`, `SOLANA_RPC_URL` (a provider URL; the key is inside it), optionally `CG_DAILY_LIMIT` (default 6,000) and `TRUSTED_PROXY_HOPS`. Never use a `NEXT_PUBLIC_` variable: it would be baked into the browser bundle. Run `npm run build && npm run check:bundle`: it fails if `.next/static` or the prerendered pages contain a `CG-…` key, the variable names, or the actual values of the two variables (matches are never printed).

**Rate limits (in memory, one process).** Per client IP per minute: 6 quote requests (`/api/quote`), 6 address lookups (`/api/holdings`), 60 for everything else; over the limit the API returns 429 with `Retry-After`. Across all visitors: Jupiter quotes 20 per minute and 4,000 per day (Jupiter's docs state 0.5 requests per second = 30 per minute for keyless use and no daily cap; the daily figure leaves room for the background quote check), address-lookup RPC calls 30 per minute and 3,000 per day; over the limit the API answers 503 "busy, try again later". CoinGecko keeps its daily cap (`CG_DAILY_LIMIT`). One Check a trade run uses 4 quotes, so one visitor can run about one and a half checks per minute.

**Client IP.** Render's documentation does not say which header carries the client address or how many hops sit in front of the service (checked 2026-12-04). Community posts say Render appends its own address to `X-Forwarded-For` and that the visitor address arrives in `CF-Connecting-IP`. TruePeg picks the address in this order: (1) the header named by `CLIENT_IP_HEADER` (on Render: `cf-connecting-ip`), if its value is an IP address; (2) otherwise the entry of `X-Forwarded-For` counted from the right by `TRUSTED_PROXY_HOPS` (default 1; anything the visitor typed is to its left); (3) otherwise everyone shares one bucket (stricter, not looser). Reading the right-most entry on Render would probably put every visitor into Render's proxy bucket, which is why `CLIENT_IP_HEADER` exists. **Check after deploying:** open `/api/health` from two connections (a PC and a phone on mobile data). The response has `client.bucket` (6 characters: the address hashed with a random per-start value, not reversible) and `client.method` (`header` / `xff` / `none`). Different `bucket` values mean visitors are separated. The same value on both, or `none`, means the setting is wrong. The address itself is never returned.

**Errors and logs.** API errors return a short fixed sentence. URLs, keys, paths and stack traces are never returned or logged; a connection error from the RPC or CoinGecko is replaced by "unreachable" before it can carry a URL. Inputs are validated: the ticker must be in the token list, the amount 1 to 1,000,000, the side `sell` or `buy`, and the address valid base58 (400 otherwise).

**Response headers.** `Content-Security-Policy` (own origin only: no external scripts, connections, fonts or images; `frame-ancestors 'none'`), `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`, `Strict-Transport-Security`. Next.js needs inline scripts, so `script-src` includes `'unsafe-inline'`.

**`/api/warm`.** Safe for anyone to call: it does nothing unless the last snapshot is 300 seconds old or more, refreshes at most once per 300 seconds (60 seconds after a failure), and shares the 60 per minute per IP limit.

**When the CoinGecko key expires (2026-12-31).** The hackathon key works until 2026-12-31. After that CoinGecko is expected to reject the key (the exact response is untested). While the process still holds a snapshot, the Board keeps showing it with "Refresh failed; showing the HH:MM UTC data" and nothing new. After a restart there is no snapshot and the Board shows "Failed to load". Multipliers (Solana) and Jupiter quotes still work, but Check a trade needs the snapshot. Replace the key in the environment and redeploy to recover.

**How to stop it.** Suspend the service in the Render dashboard (everything stops). To stop only the CoinGecko spending, set `CG_DAILY_LIMIT=1` and redeploy (the app then shows the last snapshot until restart). If a key leaks, revoke it at the provider first, then replace it in the environment.

**Dependencies.** `npm audit --omit=dev`: 0 vulnerabilities (2026-12-04).

## Honest limits

- **The reference price is about 10 minutes old.** CoinGecko republishes each futures row about every 10 minutes. TruePeg compares at the same moment, but a market-wide move can still look like a gap for a few minutes.
- **A quote is not a fill.** Pool quotes and Jupiter quotes are values at the moment of the request. Stock tokens carry issuer controls (Token-2022 Pausable and TransferHook), so a size that passes in the calculation may not trade for real.
- **The record is in memory for 24 hours.** Episodes and history are kept in the server's memory only, nothing is written to disk, and a restart clears them (rows say `Warming up` for the first 10–15 minutes).
- **Pool quote covers Raydium CLMM only** (28 of the 36 listed tokens' main pools, 2026-12-13). Other DEXes show "Pool quote unavailable for this DEX" and are judged from the last trade and a routed quote.
- **Not investment advice.** TruePeg does not place trades, generate signals or claim returns.

More detail:

- **Futures are not the spot fair price of a stock.** A perpetual future carries its own basis, funding and venue differences; venues commonly differ by 0.15–0.20%. That is why the reference comes with a confidence range, and why a gap inside it is shown as `In line`. The same-time comparison fixes the reference lag, not the futures' own basis: the futures rows of different venues are not all stamped at the same moment, so a market-wide move can still look like a gap (hence `Reference may be lagging`). History is sampled once per refresh (about every 2 minutes with visitors, about every 5 minutes with only `/api/warm`), so the time match is as coarse as that.
- **Pool prices are last-trade prices.** A pool with low liquidity (under $50k) or with no trades in the last hour can be far from where a fill would happen. Such rows (and pools with fewer than 5 trades in the last hour or whose last trade was more than 30 minutes ago) are tagged `Low liquidity` / `Stale price` and read `Not comparable`.
- **Price impact is not the pool's premium or discount.** It compares the quote with the pool's current price; `vs reference price` compares it with the futures reference. Both are shown so size effects and pool gaps are not mixed up.
- **Jupiter quotes are reference values** at the moment of the request, not guaranteed fills. Large sizes can return no route ("No route at this size").
- **Onchain liquidity is read for the main pool of each token and the $10k+ pools of a Token page.** Pools of the DEXes listed above that the method cannot read stay `unverified`.
- **The 15-minute window around a multiplier change is TruePeg's choice.** xStocks' documentation advises pausing around an activation time for a brief window but gives no length.
- **US market hours** follow NYSE's official holiday and early-close calendar, checked through 2027-12-31. Nasdaq's extended hours on early-close days are unconfirmed. Some venues also trade overnight (since 2026-12-07) and on weekends (reportedly, since 2026-12-12); TruePeg labels those hours "Outside regular and extended hours" and does not use the stock's own price then. The futures reference is unaffected.
- **Public RPC and API limits.** The default Solana RPC is rate-limited; set `SOLANA_RPC_URL` for anything beyond a demo.
- Not financial advice; no trading signals.

## When a service is down

| Down | What you see |
|---|---|
| CoinGecko, or the daily call limit reached | The last snapshot, with its time ("Refresh failed; showing the HH:MM UTC data"). With no snapshot yet: "Failed to load" and the reason. Nothing is invented |
| Solana RPC | The Board still loads. Multipliers are missing (so no per-share price or verdict) and liquidity is shown as displayed, marked `unverified`, with a warning |
| Jupiter | Check a trade still shows the five checks; each quote reads "Quote unavailable — try again" with a button that retries only that row (rows that worked stay). "No route at this size" is a result, not a failure: Jupiter has no route for that size |

## Project layout

```
app/            Next.js App Router pages and API routes (server-side data access)
lib/            params (all thresholds), coingecko (cache, budget), solana, onchain, universe, reference, band, fairvalue, snapshot, board, detail, flow, jupiter, checks, check, glossary
tests/          vitest unit tests (fixed data from real measurements)
data/           static BRK.Bx 36-hour example
```

## Theme and language

- **Theme**: Light / Dark / Auto (follows the OS), chosen in the header and kept in `localStorage` (`truepeg-theme`). `public/theme-init.js` sets `data-theme` and `lang` on `<html>` before first paint, so there is no light-to-dark flash. It is an external same-origin file, so the CSP `script-src` did not need a hash or a wider `unsafe-inline`.
- **Language**: English (default) and Japanese (`truepeg-lang`; first visit follows the browser language). Strings live in `lib/i18n/en.ts` and `lib/i18n/ja.ts` (the keys must match: a missing key is a type error). Tickers, numbers, DEX names, addresses and the CoinGecko attribution carry `translate="no"`. English sentences built on the server are translated by `lib/i18n/dyn.ts`; a sentence not in that table is shown in English.
- Colours, sizes and spacing are CSS variables in `app/globals.css`; `tests/contrast.test.ts` checks every text/background pair at 4.5:1 or more in both themes.
