"use client";

import { useEffect, useState, type RefObject } from "react";

/** 要素の実際の幅（px）。SVG を viewBox で縮めると文字も縮んで 12px を下回るため、幅に合わせて座標を作り直すのに使う。
 *  サーバーの描画と最初の描画は initial、マウント後に実測値へ置き換える */
export function useWidth(ref: RefObject<HTMLElement | null>, initial: number): number {
  const [w, setW] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const x = Math.floor(el.getBoundingClientRect().width);
      if (x > 0) setW(x);
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}
