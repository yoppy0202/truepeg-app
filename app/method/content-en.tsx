import { UNRELIABLE_GAP } from "@/lib/params";
import { THRESHOLDS } from "@/lib/checks";
import { pctAbs } from "@/lib/format";
import { EMPTY_RATIO, LAST_TRADE_MAX_MIN, MIN_TRADES_H1, LAG_MIN_TOKENS, QUOTE_BG_PER_MIN, QUOTE_CHECK_TTL_MS, QUOTE_CHECK_USD, MIN_BAND_BPS, MIN_RESERVE_USD, REF_FRESH_MIN, REF_TOP_N, THIN_RESERVE_USD } from "@/lib/params";
import { CALENDAR_VERIFIED_THROUGH } from "@/lib/fairvalue";
import { GLOBAL_LIMITS } from "@/lib/limits";
import { HISTORY_KEEP_SEC, HISTORY_NEAR_SEC, MAX_BAND_BPS, OBS_MAX_POINTS, OBS_RESTART_NOTE_SEC, POOL_QUOTE_DETAIL_TTL_MS, POOL_QUOTE_TTL_MS, SUSTAIN_SEC } from "@/lib/params";

const k = (n: number) => `$${n.toLocaleString("en-US")}`;

/** How it works の本文（英語）。しきい値は lib/params.ts から出す */
export function MethodEn() {
  return (
    <>
    <section className="fool" aria-labelledby="fool-h">
      <h2 id="fool-h">Three ways a premium can fool you</h2>
      <div className="fool-grid">
        <article className="fool-card">
          <h3>1. The time lag</h3>
          <p>The reference price is about 10 minutes old. Compared with the pool price <em>now</em>, a gap that closes within a few minutes looks like a premium or discount. TruePeg compares the two at the same time, and only calls a gap a premium or discount once it has lasted 10 minutes.</p>
          <p className="fool-eg"><strong>Example (2026-12-09):</strong> four tokens were outside their band on the Board for under a minute. All four were marked Watching; none was called a premium or discount.</p>
        </article>
        <article className="fool-card">
          <h3>2. The apparent liquidity</h3>
          <p>A pool can show a large liquidity figure while very little sits near the price. Estimating a concentrated-liquidity pool with the constant-product formula (x·y=k) misjudges the slippage badly. TruePeg computes it from the pool&apos;s actual state.</p>
          <p className="fool-eg"><strong>Example (TSLAx, 2026-12-09):</strong> reported liquidity $1.9M, but moving the price 1% takes about $25k.</p>
        </article>
        <article className="fool-card">
          <h3>3. The multiplier</h3>
          <p>One token is not always one share. Dividends and splits change the onchain multiplier, and a pool price that ignores it looks wrong by exactly that factor. TruePeg divides every pool price by the effective multiplier first. Correcting for the multiplier is necessary, but it is the easy part.</p>
          <p className="fool-eg"><strong>Example (STRCx, 2026-12-03):</strong> pool price $109.48, multiplier 1.10916, reference $98.69. Ignore the multiplier and STRCx looks 10.9% above the stock; corrected, the gap is about +0.02%.</p>
        </article>
      </div>
    </section>
    <h2>Which tokens</h2>
    <p>
      Tokens come from CoinGecko&apos;s RWA list (issuer xStocks, Solana mint starting with Xs). A token is shown when it has a USD-quoted pool with {k(MIN_RESERVE_USD)} or more in liquidity. Look-alike tokens are never used.
    </p>
    <p>
      <strong>Which pool.</strong> TruePeg picks the USD pool with the most liquidity <em>among the pools that traded in the last hour</em>. If no pool traded in the last hour, it falls back to the pool with the most liquidity and the row reads Stale price. For pools with few trades, the price field can be stale: a pool whose last trade was more than {LAST_TRADE_MAX_MIN} minutes ago, or with fewer than {MIN_TRADES_H1} trades in the last hour, is marked Stale price and is not judged.
    </p>
    <p>
      <strong>Liquidity, checked onchain.</strong> Liquidity figures can lag for empty concentrated-liquidity pools. TruePeg reads the pool&apos;s token accounts onchain (Token and Token-2022, through Solana RPC, cached for 10 minutes) and values them as the xStock amount × the pool price plus the other side (stablecoins at $1). A verified figure is marked <code>onchain</code>, and the displayed figure stays in the tooltip. If the onchain value is under {Math.round(EMPTY_RATIO * 100)}% of the displayed figure, the pool is marked <code>Empty pool</code> and the row is Not comparable. If the accounts cannot be read, the figure stays as displayed and is marked <code>unverified</code>; nothing is estimated. Right after the server starts, the Board does not wait for this check: rows show the displayed figure marked <code>verifying…</code> and are judged by the usual rules, then switch to <code>onchain</code> (or <code>Empty pool</code>) once the accounts are read, usually within about two minutes.
    </p>

    <h2>Price per share</h2>
    <p>The pool price divided by the token&apos;s effective onchain multiplier (Token-2022 <code>scaledUiAmountConfig</code>). The effective multiplier is the next multiplier once its activation time has passed, otherwise the current one.</p>

    <h2>Reference price ± confidence</h2>
    <p>
      The reference price is the median of the {REF_TOP_N} most-traded perpetual futures that traded in the last {REF_FRESH_MIN} minutes. CoinGecko republishes each futures row about every 10 minutes, so the reference is up to about 10 minutes old (quote age = median seconds since those markets last traded).
    </p>
    <p>
      Confidence = max({pctAbs(MIN_BAND_BPS)}, spread across those {REF_TOP_N} markets) + how far the pool price moved between the price samples on either side of the reference time (the uncertainty of the time match). It is at most {pctAbs(MAX_BAND_BPS)}; a wider range is Not comparable (fast market).
    </p>
    <h2>Compared at the same time</h2>
    <p>
      The reference is about 10 minutes old, so comparing it with the pool price <em>now</em> would show gaps that do not exist: a stock that moves 3% in ten minutes (the open, news) drags the token with it. TruePeg keeps the last {HISTORY_KEEP_SEC / 60} minutes of each pool&apos;s price per share and compares the reference with the pool price <strong>at the reference time</strong> (now minus the quote age; interpolated between the two samples around it, or the nearest sample within {HISTORY_NEAR_SEC / 60} minutes). The shown gap is that same-time gap. A Pool quote or routed quote (a value from now) is moved back to the reference time by the same ratio (Sell × pool price then ÷ pool price when the quote was computed), so the pool&apos;s own movement since then is not counted as a gap. The page says &quot;Compared at HH:MM UTC&quot;.
    </p>
    <p>
      Right after a restart there is no price history yet (about 10 to 15 minutes): rows say <strong>Warming up</strong> and show no verdict. TruePeg does not fall back to comparing with the pool price now. If a token&apos;s main pool changes (for example overnight to another DEX), its history is dropped and the row says Warming up again, so prices of two pools are never mixed.
    </p>
    <h2>Only a lasting gap is a premium or discount</h2>
    <p>
      TruePeg&apos;s reference price is about 10 minutes old. A gap that disappears within a few minutes (futures move first and the pool catches up) cannot be told from a lasting gap by one reading. So TruePeg keeps each token&apos;s same-time results in memory (last 24 hours, up to {OBS_MAX_POINTS} points per token; cleared when TruePeg restarts) and shows <strong>Premium or Discount only when the gap has stayed outside the band, in the same direction, for {SUSTAIN_SEC / 60} minutes or more</strong> of reference time (at least two readings that far apart, none back inside the band in between). Until then the row is <strong>Watching</strong>: <em>Outside the band since HH:MM UTC (N min). Shown as a premium or discount once it has lasted {SUSTAIN_SEC / 60} minutes.</em> A Premium or Discount row shows how long it has lasted (&quot;for 25 min&quot;). One reading back inside the band restarts the count, and so does a change of direction. After a restart the count starts from zero, so the &quot;since&quot; time can be later than the real start; the note says <em>since TruePeg last restarted</em> when the first reading is within {OBS_RESTART_NOTE_SEC / 60} minutes of the start. Watching rows are not counted as In line, Premium or Discount; use the Watching filter on the Board.
    </p>

    <h2>What the chart shows</h2>
    <p>
      The token page has a chart, <strong>Deviation over time</strong>. The horizontal axis is time (UTC; 2h, 6h or 24h, only where records exist). The vertical axis is the gap to the reference price, fixed at ±1.0% (it widens to ±2%, ±5% or ±10% only when a value goes beyond it). The reference price is about 10 minutes old, so the chart compares the two at the same time: the zero line is the reference price and the green band is the confidence range (it changes over time). The grey area is the Pool quote: its top edge (solid line) is the price to buy and its bottom edge (dashed line) the price to sell, joined only between readings where a Pool quote was computed (no line across a gap of more than 20 minutes or a Not comparable stretch; a pool with no Pool quote shows the pool price&apos;s gap at the reference time as a line instead). A tinted background marks a <strong>premium or discount that lasted {SUSTAIN_SEC / 60} minutes or more</strong> (Premium side warm, Discount side blue), with its length and largest gap written above it; hatching is time when the token could not be compared (Warming up and so on). One sentence above the chart sums up the period shown. Hover, tap or use the ← → keys to read the values; the same values are in a table below the chart. Only a gap that lasted {SUSTAIN_SEC / 60} minutes is called a premium or discount. Shorter moves outside the band (and Watching) are not tinted, since the line is visible outside the band; they are listed as <em>brief moves</em>, folded under the list, and are not used for the verdict. The records live in the server&apos;s memory for 24 hours (up to {OBS_MAX_POINTS} points per token) and are cleared when TruePeg restarts; if a token&apos;s main pool changes, its record starts again. Readings are taken every 2 to 5 minutes, so an episode&apos;s start and end are only as exact as that.
    </p>
    <p>
      <strong>The bar at the top of the Board (&quot;Episodes in the last 24 hours&quot;)</strong> counts the same episodes across all tokens, from the same records. Four rules: (1) only episodes that lasted {SUSTAIN_SEC / 60} minutes or more are counted; shorter ones are counted separately as brief. (2) An episode that has not ended is left out of &quot;time back inside the band&quot; (including it would make the time look shorter) and is shown as ongoing. (3) An episode that was already under way when the record began has an unknown start: its time is shown as &quot;at least&quot; and it is left out of the median. (4) With fewer than 3 finished episodes TruePeg does not show a median, only the individual times. If the record is shorter than 24 hours (after a restart) the bar says so. These are past episodes, not a forecast.
    </p>

    <h2>Verdicts</h2>
    <ul>
      <li><strong>In line</strong>: the gap is smaller than the confidence range, so it may not be real.</li>
      <li><strong>Premium / Discount</strong>: <strong>Premium means you could sell above the reference price; Discount means you could buy below it</strong>, by more than the confidence range. This is decided by what a $1,000 Sell or Buy would actually get (the Pool quote, or a routed quote when none can be computed), not by the pool&apos;s last trade and not by the midpoint of Sell and Buy: a pool with a 1% fee can sit anywhere within 1% of the market without anyone profiting.</li>
      <li><strong>Not comparable</strong>: no reference, warming up (no price history yet), fast market (confidence range over {pctAbs(MAX_BAND_BPS)}), low liquidity (under {k(THIN_RESERVE_USD)}), an empty pool or stale price (last trade more than {LAST_TRADE_MAX_MIN} minutes ago, or fewer than {MIN_TRADES_H1} trades in the last hour). Nothing is estimated for these, and their Premium / Discount and Without multiplier values are not shown.</li>
    </ul>
    <p>
      <strong>Unreliable pool price</strong>: shown when the pool&apos;s price per share is {Math.round(UNRELIABLE_GAP * 100)}% or more away from the reference price. The pool is probably empty or stale; its price is shown in a lighter colour.
    </p>
    <p>Futures on different venues differ by up to about 0.2%, and futures are not the spot price. That is why the confidence range never goes below {pctAbs(MIN_BAND_BPS)}.</p>

    <h2>Check a trade: the five checks</h2>
    <ul>
      <li><strong>Market hours</strong>: open = OK; pre-market / after hours = Caution; outside regular and extended hours (overnight, weekend, holiday) = Warning (with the time until the regular session). Some venues trade overnight and on weekends, but thinly, so the Warning stays.</li>
      <li><strong>Liquidity (main pool)</strong>: {k(THRESHOLDS.liquidityOk)} or more = OK; {k(THRESHOLDS.liquidityCaution)} or more = Caution; under that = Warning.</li>
      <li><strong>Price freshness (last trade)</strong>: within 5 minutes = OK; within 1 hour = Caution; over 1 hour = Warning.</li>
      <li><strong>Next multiplier</strong>: none = OK; activates within 24 hours = Caution; within 15 minutes before or after its activation time = Warning. xStocks&apos; documentation advises pausing around an activation but gives no length; 15 minutes is TruePeg&apos;s choice.</li>
      <li><strong>Flow through this token (turnover vs liquidity)</strong>: under 1× = OK; 1× or more = Caution; 10× or more = Warning; no flow data counts as OK.</li>
    </ul>
    <p>The page shows only how many checks need attention; there is no overall score.</p>

    <h2>Quote check</h2>
    <p><strong>Premium means you could sell above the reference price; Discount means you could buy below it.</strong> The pool&apos;s last trade (actual onchain fills) and a routed quote (not a guaranteed fill) are separate evidence. When a row is outside the confidence range, TruePeg checks it in the background against a ${QUOTE_CHECK_USD.toLocaleString("en-US")} Jupiter quote (Sell and Buy, price per share after the multiplier; RFQ market-maker routes are excluded). This table is used when no Pool quote can be computed (see the next section). TruePeg never rewrites an outside-band pool price to In line. When the quote does not settle it, it shows both:</p>
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th scope="col">Pool price (last trade)</th><th scope="col">Routed quote</th><th scope="col">Verdict</th><th scope="col">% on the board</th></tr>
        </thead>
        <tbody>
          <tr><td>Inside the range</td><td>(not fetched)</td><td>In line</td><td>Gap at the pool price</td></tr>
          <tr><td>Outside</td><td>Sell above the reference range</td><td>Premium (quote-checked)</td><td>Sell against the reference</td></tr>
          <tr><td>Outside</td><td>Buy below the reference range</td><td>Discount (quote-checked)</td><td>Buy against the reference</td></tr>
          <tr><td>Outside</td><td>Neither</td><td>Pool and quote differ</td><td>Both: Pool −8.2% · Quote −0.3%</td></tr>
          <tr><td>Outside</td><td>Not available</td><td>Not comparable (quote unavailable)</td><td>None</td></tr>
          <tr><td>Outside</td><td>Waiting in the queue</td><td>Checking quote… (last result if any)</td><td>Dimmed</td></tr>
        </tbody>
      </table>
    </div>
    <p>For Pool and quote differ the note reads: The onchain pool trades N% from the reference; a routed quote does not. A quote is not a guaranteed fill. The token page and Check a trade show how each quote was routed (via …). If the routed Sell is above the reference range (or the Buy below it), the verdict is Premium (or Discount), marked quote-checked, and the % shown is that Sell (or Buy) against the reference (the pool-price gap stays on the token page). If the quotes cannot be had, the row is Not comparable (quote unavailable: could not confirm the pool price) and no % is shown; it returns to a normal verdict once a quote is had. While a row is being re-checked, its last result keeps showing with its age (quote-checked 6 min ago, for up to 60 minutes). Rows outside the range wait in a queue and are checked one at a time (Sell and Buy), largest liquidity first, cached for {QUOTE_CHECK_TTL_MS / 60_000} minutes, at most {QUOTE_BG_PER_MIN} background quotes per minute (the rest continue in the next minute); a Check a trade request always goes first. A row whose turn has not come shows Checking quote…. Quote unavailable is shown only after a quote was actually tried and failed twice (the second try one minute after the first). Rows fill in after the first response.</p>
    <p><strong>Reference may be lagging.</strong> The futures reference is about 10 minutes old. When {LAG_MIN_TOKENS} or more tokens are quote-checked as Premium (or {LAG_MIN_TOKENS} or more as Discount) in the same refresh, TruePeg adds a small &quot;Reference may be lagging&quot; note beside those verdicts and one line above the table with the reference&apos;s age, because a market-wide move can look like a gap until the reference catches up. It is a note only: verdicts, percentages and ranges are not changed.</p>

    <h2>Pool quote (computed from pool state)</h2>
    <p>For Raydium CLMM pools, TruePeg also computes what a ${QUOTE_CHECK_USD.toLocaleString("en-US")} Sell and Buy would receive from the pool&apos;s own state, read onchain (read-only): the pool account, its fee tier (AmmConfig), the tick arrays around the current price, and the pool&apos;s tick-array bitmap and bitmap-extension account. The arithmetic is integer (BigInt) with the same formulas and rounding directions as the Raydium CLMM program, and the pool&apos;s fee is included. A tick array that is not found is never assumed to hold no liquidity: the bitmap says whether it is initialized, and when that cannot be established the Pool quote is unavailable and no value is made up. It is also unavailable for a token with a Token-2022 transfer fee, and for a swap that would cross a tick holding limit orders. It is a calculation from pool state, not a route and not a guaranteed fill. Stock tokens carry issuer controls (Token-2022 Pausable and TransferHook), so a quantity that passes in the calculation may not trade for real.</p>
    <p>It is computed only for a row outside the confidence range that passes the trade and liquidity conditions, and only for Raydium CLMM pools (the Orca Whirlpool and Meteora DLMM pools show &quot;Pool quote unavailable for this DEX&quot;). Those rows wait in the same kind of queue as routed quotes, largest liquidity first, one at a time; the result is cached for {POOL_QUOTE_TTL_MS / 60_000} minutes and, while it is being refreshed, the last result keeps showing with its age. The token page and Check a trade compute it when opened (cached {POOL_QUOTE_DETAIL_TTL_MS / 60_000} minutes). Reading the chain is a separate budget from Jupiter: at most {GLOBAL_LIMITS.poolQuoteRpc.perMin} reads a minute and {GLOBAL_LIMITS.poolQuoteRpc.perDay.toLocaleString("en-US")} a day, a read being about 75–150 KB. The verdict table replaces the quote-check table above for these rows:</p>
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th scope="col">Pool price (last trade)</th><th scope="col">Pool quote</th><th scope="col">Verdict</th><th scope="col">% on the board</th></tr>
        </thead>
        <tbody>
          <tr><td>Inside the range</td><td>(not computed)</td><td>In line</td><td>Gap at the pool price</td></tr>
          <tr><td>Outside</td><td>Sell above the reference range</td><td>Premium (onchain)</td><td>Sell against the reference (Sell +0.8%). If the routed Sell is inside the range: A routed quote is closer to the reference (not guaranteed).</td></tr>
          <tr><td>Outside</td><td>Buy below the reference range</td><td>Discount (onchain)</td><td>Buy against the reference (Buy −7.9%). If the routed Buy is inside the range: the same note.</td></tr>
          <tr><td>Outside</td><td>Neither (the reference sits between Sell and Buy, or near)</td><td>In line</td><td>Two lines: Sell −0.35% / Buy +1.74%. The reference sits between this pool&apos;s sell and buy prices (pool fee 1.00%).</td></tr>
          <tr><td>Outside</td><td>Cannot be computed</td><td>The quote-check table above</td><td>As above</td></tr>
        </tbody>
      </table>
    </div>
    <p>Pool and quote differ is not used for a row with a Pool quote: the gap between the last trade and the Pool quote is normal (CoinGecko can lag, and the pool fee is a width, not a point). The midpoint of Sell and Buy is not a price anyone can trade at, so it decides nothing. A small &quot;onchain&quot; mark beside the verdict tells it apart from quote-checked. In the Board&apos;s Within-band bar the band is the reference price ± the confidence range, the thick line runs from the price to sell to the price to buy in this pool (the Pool quote; a row with no Pool quote draws its routed quote&apos;s Sell and Buy instead; if the reference line falls inside it, the reference sits between what the pool pays and charges), and the last trade is a small dot. The routed quote is no longer drawn in the bar; the token page states it in a sentence. At the top of the token page, one sentence gives the verdict, and a three-row table (reference, sell in this pool, buy in this pool) gives the prices; a small scale below it marks the same numbers directly. The token page shows three pieces of evidence (pool price, Pool quote, routed quote) and a small &quot;Depth near the price&quot; table: the amount that moves the pool price by 1%, 5% and 10% on the Sell and Buy side, counted only where the bitmap was checked (otherwise it says more than). Check a trade adds the amount within ±1% of the price to the liquidity check.</p>

    <h2>When futures prices are unavailable</h2>
    <p>If CoinGecko cannot return the futures prices for a few minutes, the Board, token pages and Check a trade still show pool prices, liquidity, multipliers and quotes. Every token is Not comparable (reference temporarily unavailable) until the next successful refresh; nothing is estimated. Retries are spaced out (1, 2, 5, then 15 minutes), and while they are, the last complete snapshot is shown with its time.</p>

    <h2>Flow: newest pools</h2>
    <p>The Flow page lists the most recently created pools quoted in a stock token, newest first, with how long ago each was created. It shows the newest 10 and a Show all button for the rest. Rows under $1,000 of liquidity are dimmed and marked Low liquidity, not hidden. Newly created pools are unvetted, and a token name can imitate a real ticker: a name CoinGecko reports as [invalid] is shown as (unnamed token) with the start and end of its mint address. Pool names link (the box-and-arrow mark) to the pool on GeckoTerminal, CoinGecko's own page, so you can check where the numbers come from; TruePeg never links to a trading screen. The page fetches at most 100 of the newest pools (5 pages of 20; the cap is on the count, not on time). The trend above the table is computed only from those pools: how many were created in what span and about how many per hour, which stock tokens they are quoted in, how many were created in each UTC hour (the first and last hours can be partial), and the total liquidity and 24-hour volume. It is not a view of the whole market. Pages 3 to 5 are cached for 10 minutes to keep the number of CoinGecko calls down.</p>

    <h2>Check a trade: cost at your size</h2>
    <ul>
      <li><strong>Quotes</strong> come from Jupiter (Sell: token → USDC; Buy: USDC → token), one at a time. They are reference values, not guaranteed fills.</li>
      <li><strong>Price impact</strong>: the quote&apos;s price per share against the main pool&apos;s current price per share. It grows with size (negative when selling, positive when buying).</li>
      <li><strong>vs reference price</strong>: the quote&apos;s price per share against the reference price. Sell: negative means you receive less than the reference. Buy: positive means you pay more.</li>
      <li><strong>Largest size with price impact under {THRESHOLDS.ladderPct.toFixed(2)}%</strong>: judged on price impact only, so it shows the effect of size and not a pool&apos;s premium or discount.</li>
    </ul>

    <h2>US market hours</h2>
    <p>
      Holidays and early closes follow NYSE&apos;s official calendar (nyse.com/trade/hours-calendars), checked through {CALENDAR_VERIFIED_THROUGH}; later dates use weekday and clock only. On early-close days NYSE American/Arca/National/Texas late sessions end at 5:00 pm ET; Nasdaq&apos;s extended hours on those days are unconfirmed.
    </p>
    <p>
      The schedule above covers the regular session and the pre-market and after-hours sessions only. Since 7 December 2026 some US venues have also traded overnight (about 9:00 pm to 4:00 am ET on weekdays), and since 12 December a few venues have reportedly traded on weekends (secondary reports). Those hours are labelled &quot;Outside regular and extended hours&quot;, and the stock itself may still be trading, thinly. The reference price is a futures price that trades 24/7, so the comparison is not affected. TruePeg does not use the stock&apos;s own overnight or weekend price.
    </p>
    </>
  );
}
