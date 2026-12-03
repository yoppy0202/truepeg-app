import Link from "next/link";

export function Nav() {
  return (
    <nav className="nav">
      <Link href="/" className="wordmark">True<span>Peg</span></Link>
      <Link href="/">Board</Link>
      <Link href="/flow">Flow</Link>
      <Link href="/check">Check a trade</Link>
      <Link href="/glossary">Glossary</Link>
      <Link href="/method">How it works</Link>
    </nav>
  );
}

export function Footer() {
  return (
    <footer>
      Data by <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko API</a>
    </footer>
  );
}
