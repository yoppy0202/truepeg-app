// 固定データ: research-repo の data/p0d_result.json（2026-12-02 22:19Z 取得）の値。
export const NFLX = {
  mint: "XsEH7wWfJJu2ZT3UCFeVfALnVA6CP5ur7Ee11KmzVpL",
  multiplier: 1.0,
  newMultiplier: 10.0,
  effectiveAt: 1763337300,
  poolPrice: 600.1635467963603,
  ref: 60.23,
};

export const STRC = {
  mint: "Xs78JED6PFZxWc2wCEPspZW9kL3Se5J7L5TChKgsidH",
  multiplier: 1.1091574556544674,
  newMultiplier: 1.1096064163731432,
  effectiveAt: 1796261400,
  poolPrice: 109.483,
  /** 指示書の値（倍率 1.10916・参照 98.690） */
  multiplierRounded: 1.10916,
  ref: 98.69,
};

/** Solana RPC getAccountInfo（jsonParsed）の形に作った mint アカウント */
export function mintAccount(s: { multiplier: number; newMultiplier: number; effectiveAt: number }) {
  return {
    data: {
      parsed: {
        info: {
          extensions: [
            { extension: "metadataPointer", state: {} },
            {
              extension: "scaledUiAmountConfig",
              state: {
                multiplier: String(s.multiplier),
                newMultiplier: String(s.newMultiplier),
                newMultiplierEffectiveTimestamp: s.effectiveAt,
              },
            },
          ],
        },
      },
    },
  };
}
