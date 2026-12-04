// 棒グラフの操作（キーボードと指・マウスの位置）の計算。画面を持たない純粋な関数にして、テストできるようにする。

/** ← → Home End で選ぶ棒を動かす。長さ 0 のとき・関係のないキーは null（何もしない）。まだ何も選んでいなければ 0 から */
export function nextIndex(key: string, current: number | null, length: number): number | null {
  if (length <= 0) return null;
  const cur = current === null ? 0 : Math.min(Math.max(current, 0), length - 1);
  if (key === "ArrowRight") return Math.min(length - 1, cur + 1);
  if (key === "ArrowLeft") return Math.max(0, cur - 1);
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  return null;
}

/** 画面上の x（clientX）から、何本目の棒かを返す。棒の外（左の目盛り・右の余白）は null。
 *  viewW は SVG の viewBox の幅、padL は左の余白、bw は棒 1 本の幅（viewBox の単位） */
export function indexAt(clientX: number, rectLeft: number, rectWidth: number, viewW: number, padL: number, bw: number, length: number): number | null {
  if (rectWidth <= 0 || bw <= 0) return null;
  const k = Math.floor((((clientX - rectLeft) / rectWidth) * viewW - padL) / bw);
  return k >= 0 && k < length ? k : null;
}
