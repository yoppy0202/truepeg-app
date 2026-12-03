import Link from "next/link";

export function Nav() {
  return (
    <nav className="nav">
      <Link href="/"><strong>TruePeg</strong></Link>
      <Link href="/">一覧</Link>
      <Link href="/flow">資金の流れ</Link>
      <Link href="/holdings">保有の確認</Link>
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
