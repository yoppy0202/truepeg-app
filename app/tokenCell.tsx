"use client";

import Link from "next/link";
import { useT } from "@/app/i18n";
import { PoolLink } from "@/app/poolLink";

/** Board の Token 列: ティッカー（詳細へのリンク）・プールへのリンク・会社名。ティッカーとミントはブラウザの自動翻訳で訳させない（translate="no"） */
export function TokenCell({ ticker, name, mint, poolAddress }: { ticker: string; name?: string; mint: string; poolAddress: string }) {
  const { t } = useT();
  return (
    <span title={mint}>
      <span translate="no">
        <Link href={`/token/${encodeURIComponent(ticker)}`}><strong>{ticker}</strong></Link>
      </span>{" "}
      <PoolLink address={poolAddress}><span className="sr-only">{t("pool.view")}</span></PoolLink>
      {name && <span className="co">{name}</span>}
    </span>
  );
}
