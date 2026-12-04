// しきい値と式の数値は、ここ 1 か所だけで決める。How it works（/method）・画面の説明・README は、ここから出す
// （README との一致は tests/docs.test.ts が確かめる）。値を変えたら README も直す。

/** confidence の下限（内部単位 1/100 %）= 0.20%。別の取引所の先物どうしで最大 0.2% ほど差が出る（実測 0.15〜0.20%）ため */
export const MIN_BAND_BPS = 20;

/** 一覧に出す・採用プールにする最小の流動性（USD） */
export const MIN_RESERVE_USD = 10_000;
/** Flow の「新しいプール」で、これ未満の行は薄く表示して Low liquidity を付ける（隠さない） */
export const LOW_LIQUIDITY_USD = 1_000;
/** これ未満は Low liquidity */
export const THIN_RESERVE_USD = 50_000;
/** 1 株あたりが参照価格とこれ以上（割合）離れると Unreliable pool price */
export const UNRELIABLE_GAP = 0.2;

/** チェーン上の評価額が、表示値のこの割合未満なら Empty pool */
export const EMPTY_RATIO = 0.1;
/** チェーン上の残高のキャッシュ（ミリ秒） */
export const ONCHAIN_TTL_MS = 10 * 60_000;

/** /api/warm は、最後の組がこの秒数より古いときだけ更新する（閲覧があるときの更新は SNAPSHOT_TTL_MS = 120 秒のまま） */
export const WARM_STALE_SEC = 300;

/** 参照価格の対象にする先物: 直近この分数に約定した、出来高上位の N 市場 */
export const REF_FRESH_MIN = 15;
export const REF_TOP_N = 5;

/** Check a trade のしきい値（画面の注記・/method にそのまま書く） */
export const THRESHOLDS = {
  liquidityOk: 500_000,
  liquidityCaution: THIN_RESERVE_USD,
  /** 有効時刻の前後（秒）。xStocks の公式ドキュメントは「活性化の時刻の前後に、一時的に取引を止める」ことを勧めるが、分数は書いていない。15 分は TruePeg の置き方 */
  multiplierWindowSec: 15 * 60,
  multiplierSoonSec: 24 * 3600,
  turnoverCaution: 1,
  turnoverWarning: 10,
  /** Size ladder: Price impact がこれ以内の最大の額（%） */
  ladderPct: 0.3,
} as const;
