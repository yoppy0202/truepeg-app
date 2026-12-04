"use client";

import { useState } from "react";
import { GECKO_LINK_TITLE, geckoPoolUrl, shortAddr } from "@/lib/poolLinks";

/** プールの確認用リンク（GeckoTerminal）。新しいタブで開く。アドレスの形が外れていればリンクにせず、文字だけ出す */
export function PoolLink({ address, children }: { address: string; children: React.ReactNode }) {
  const href = geckoPoolUrl(address);
  if (!href) return <>{children}</>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title={GECKO_LINK_TITLE}>
      {children}{" "}<span aria-hidden="true" className="ext">↗</span>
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
