"use client";

import { useState } from "react";
import { GECKO_LINK_TITLE, geckoPoolUrl, shortAddr } from "@/lib/poolLinks";

/** 外部リンクの印（四角から右上に矢印が出る形）。編集の印に見えないようにインラインの SVG。読み上げからは外す */
export function ExtIcon() {
  return (
    <svg className="ext" width="13" height="13" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M5 2.5H2.5v7h7V7" />
      <path d="M7 2h3v3" />
      <path d="M10 2 5.5 6.5" />
    </svg>
  );
}

/** プールの確認用リンク（GeckoTerminal）。新しいタブで開く。アドレスの形が外れていればリンクにせず、文字だけ出す */
export function PoolLink({ address, children }: { address: string; children: React.ReactNode }) {
  const href = geckoPoolUrl(address);
  if (!href) return <>{children}</>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title={GECKO_LINK_TITLE}>
      {children}{" "}<ExtIcon />
    </a>
  );
}

/** 短縮したアドレス（先頭 4…末尾 4）とコピーのボタン */
export function CopyAddress({ address, label = "Copy address", copy = "Copy", copied = "Copied" }: { address: string; label?: string; copy?: string; copied?: string }) {
  const [done, setDone] = useState(false);
  return (
    <span className="addr">
      <code title={address}>{shortAddr(address)}</code>{" "}
      <button
        type="button"
        className="copy"
        aria-label={label}
        onClick={() => {
          void navigator.clipboard
            ?.writeText(address)
            .then(() => {
              setDone(true);
              setTimeout(() => setDone(false), 1500);
            })
            .catch(() => undefined);
        }}
      >
        {done ? copied : copy}
      </button>
    </span>
  );
}
