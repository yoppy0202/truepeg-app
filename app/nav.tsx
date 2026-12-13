"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { usePrefs, useT } from "@/app/i18n";
import { HeaderStatus } from "@/app/status";
import { LANGS, LANG_NAMES, type Lang } from "@/lib/i18n";
import { THEMES } from "@/lib/theme";

const LINKS = [
  { href: "/", key: "nav.board" },
  { href: "/flow", key: "nav.flow" },
  { href: "/check", key: "nav.check" },
  { href: "/glossary", key: "nav.glossary" },
  { href: "/method", key: "nav.method" },
] as const;

/** ヘッダー: ワードマーク・ナビ（現在のページは下線）・テーマ（3 つ並び）・言語 */
export function Header() {
  const path = usePathname();
  const { t } = useT();
  const { theme, setTheme, lang, setLang } = usePrefs();
  const current = (href: string) => (href === "/" ? path === "/" || path.startsWith("/token") : path.startsWith(href));
  return (
    <header className="site-header">
      <div className="inner">
        <Link href="/" className="wordmark" translate="no">True<span>Peg</span></Link>
        <nav className="nav" aria-label={t("nav.main")}>
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} aria-current={current(l.href) ? "page" : undefined}>{t(l.key)}</Link>
          ))}
        </nav>
        <HeaderStatus />
        <div className="tools">
          <div className="seg" role="group" aria-label={t("theme.label")}>
            {THEMES.map((v) => (
              <button key={v} type="button" aria-pressed={theme === v} onClick={() => setTheme(v)}>{t(`theme.${v}` as const)}</button>
            ))}
          </div>
          <select aria-label={t("lang.label")} value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
            {LANGS.map((l) => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}
          </select>
        </div>
      </div>
    </header>
  );
}

export function Footer() {
  const { t } = useT();
  return (
    <footer className="site">
      <span translate="no">Data by <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko API</a></span> · {t("footer.rest")} · <a href="https://github.com/yoppy0202/truepeg-app" target="_blank" rel="noopener">{t("footer.src")}</a>
    </footer>
  );
}
