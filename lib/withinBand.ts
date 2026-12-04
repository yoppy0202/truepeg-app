// Within band（信頼幅の中の位置）の計算。画面の部品（app/withinBand.tsx・Token の大きな帯）から切り離して、単体テストできるようにする。
// 横棒の中央が参照価格、中央の 50%（25%〜75%）が信頼幅。位置 = 50% + (差 ÷ 信頼幅) × 25%、4〜96% に収める。

export const BAND_MIN_PCT = 4;
export const BAND_MAX_PCT = 96;

/** 差（bps）と信頼幅（bps）から、棒の上の位置（%）。信頼幅が 0 以下・値が無いときは null */
export function bandPosition(deviationBps: number | null | undefined, bandBps: number | null | undefined): number | null {
  if (deviationBps == null || bandBps == null || !Number.isFinite(deviationBps) || !Number.isFinite(bandBps) || bandBps <= 0) return null;
  const p = 50 + (deviationBps / bandBps) * 25;
  return Math.min(BAND_MAX_PCT, Math.max(BAND_MIN_PCT, p));
}
