import { Footer, Nav } from "@/app/nav";
import { UNRELIABLE_GAP } from "@/lib/band";
import { THRESHOLDS } from "@/lib/checks";
import { CALENDAR_VERIFIED_THROUGH } from "@/lib/fairvalue";

export const metadata = { title: "How it works — TruePeg" };

const k = (n: number) => `$${n.toLocaleString("en-US")}`;

export default function Method() {
  return (
    <main className="method">
      <Nav />
      <h1>How it works</h1>
      <p className="sub">What TruePeg computes, where the numbers come from, and the thresholds behind every label. Not financial advice; TruePeg never says to buy, sell or wait.</p>

      <h2>Which tokens</h2>
      <p>
        Tokens come from CoinGecko&apos;s RWA list (issuer xStocks, Solana mint starting with Xs). A token is shown when it has a USD-quoted pool with $10k or more in liquidity. Look-alike tokens are never used.
      </p>
      <p>
        <strong>Which pool.</strong> TruePeg picks the USD pool with the most liquidity <em>among the pools that traded in the last hour</em>. If no pool traded in the last hour, it falls back to the pool with the most liquidity and the row reads Stale price. CoinGecko&apos;s liquidity figure can be wrong for an empty pool (a pool shown with $157k that held about $0.06 onchain), which is why a recent trade is required first.
      </p>

      <h2>Price per share</h2>
      <p>The pool price divided by the token&apos;s effective onchain multiplier (Token-2022 <code>scaledUiAmountConfig</code>). The effective multiplier is the next multiplier once its activation time has passed, otherwise the current one.</p>

      <h2>Reference price ± confidence</h2>
      <p>
        The reference price is the median of the five most-traded perpetual futures that traded in the last 15 minutes. CoinGecko republishes each futures row about every 10 minutes, so the reference is up to about 10 minutes old (quote age = median seconds since those markets last traded).
      </p>
      <p>
        Confidence = max(0.10%, spread across those five markets) + the pool&apos;s own price move over the quote age (5, 15 or 30 minutes), plus the same for the pool&apos;s last trade if it was not within 5 minutes.
      </p>

      <h2>Verdicts</h2>
      <ul>
        <li><strong>In line</strong>: the gap is smaller than the confidence range, so it may not be real.</li>
        <li><strong>Premium / Discount</strong>: the gap is outside the confidence range (above / below the reference price).</li>
        <li><strong>Not comparable</strong>: no reference, quote age effect unknown, low liquidity (under $50k) or stale price (no trade in the last hour). Nothing is estimated for these, and their Premium / Discount and Without multiplier values are not shown.</li>
      </ul>
      <p>
        <strong>Unreliable pool price</strong>: shown when the pool&apos;s price per share is {Math.round(UNRELIABLE_GAP * 100)}% or more away from the reference price. The pool is probably empty or stale; its price is shown in a lighter colour.
      </p>
      <p>Futures are not the spot fair price of a stock: a perpetual future carries its own basis, funding and venue differences, and venues commonly differ by 0.15–0.20%.</p>

      <h2>Check a trade: the five checks</h2>
      <ul>
        <li><strong>Market hours</strong>: open = OK; pre-market / after hours = Caution; closed = Warning (with the time until it opens).</li>
        <li><strong>Liquidity (main pool)</strong>: {k(THRESHOLDS.liquidityOk)} or more = OK; {k(THRESHOLDS.liquidityCaution)} or more = Caution; under that = Warning.</li>
        <li><strong>Price freshness (last trade)</strong>: within 5 minutes = OK; within 1 hour = Caution; over 1 hour = Warning.</li>
        <li><strong>Next multiplier</strong>: none = OK; activates within 24 hours = Caution; within 15 minutes before or after its activation time = Warning. xStocks&apos; documentation advises pausing around an activation but gives no length; 15 minutes is TruePeg&apos;s choice.</li>
        <li><strong>Flow through this token (turnover vs liquidity)</strong>: under 1× = OK; 1× or more = Caution; 10× or more = Warning; no flow data counts as OK.</li>
      </ul>
      <p>The page shows only how many checks need attention; there is no overall score.</p>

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
      <Footer />
    </main>
  );
}
