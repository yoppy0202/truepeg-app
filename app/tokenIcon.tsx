"use client";

import { useState } from "react";
import { initialOf } from "@/lib/icon";

/** 銘柄のアイコン。CoinGecko の既存の応答にある画像の URL を使い、無い・読めないときは頭文字の丸。隣に名前があるので alt は空（読み上げない） */
export function TokenIcon({ ticker, src, size = 32 }: { ticker: string; src?: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size, fontSize: Math.round(size * 0.4) };
  return (
    <span className="ticon" style={style} aria-hidden="true">
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- 外部の画像を最適化サーバーに通さない（新しい外部の呼び出しを増やさない）
        <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : (
        initialOf(ticker)
      )}
    </span>
  );
}
