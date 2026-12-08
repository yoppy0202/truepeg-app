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
/** 判定（In line / Premium / Discount）を出す条件: 採用プールの最後の約定がこの分以内、かつ直近 1 時間の約定がこの件数以上。満たさない行は Not comparable（Stale price） */
export const LAST_TRADE_MAX_MIN = 30;
export const MIN_TRADES_H1 = 5;

/** 範囲外の行を、実際の見積もり（Jupiter）で確かめる: 見積もりの額（USD、Sell と Buy）、1 回の更新で確かめる最大の行数、結果のキャッシュ、背景の確認の 1 分あたりの上限 */
export const QUOTE_CHECK_USD = 1_000;
/** Pool quote（プールの状態から計算。Raydium CLMM だけ）: 一覧の結果のキャッシュ（10 分）、詳細・Check a trade を開いたときのキャッシュ（2 分）、前回の結果を経過時間つきで出し続ける最大（60 分）、失敗後の取り直しの待ち */
export const POOL_QUOTE_TTL_MS = 10 * 60_000;
export const POOL_QUOTE_DETAIL_TTL_MS = 2 * 60_000;
export const POOL_QUOTE_SHOW_MAX_MS = 60 * 60_000;
export const POOL_QUOTE_RETRY_MS = 60_000;
/** 背景の計算の間隔（RPC に連続して当てない） */
export const POOL_QUOTE_GAP_MS = 3_000;
/** プールの設定・mint の確認結果のキャッシュ（手数料・mint の拡張は作られたら変わらない。DEX の判定も同じ期間） */
export const POOL_STATIC_TTL_MS = 6 * 3600_000;
/** 実際に試して見積もりが取れなかった行を、取り直すまでの待ち（1 回だけ。それでも取れなければ Not comparable） */
export const QUOTE_RETRY_MS = 60_000;
export const QUOTE_CHECK_TTL_MS = 15 * 60_000;
export const QUOTE_BG_PER_MIN = 8;
/** 同じ回に、同じ向き（Premium だけ、または Discount だけ）の quote-checked がこの銘柄数以上あるとき、その行に「Reference may be lagging」を添える（表示だけ。判定は変えない） */
export const LAG_MIN_TOKENS = 3;
/** 取り直している間（または取り直しに失敗している間）、前回の確かめを「◯分前」つきで出し続ける最大の長さ。これを超えたら前回の結果は使わない */
export const QUOTE_SHOW_MAX_MS = 60 * 60_000;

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

/** 同じ時刻で比べる（指示 27）: プール価格の履歴を持つ長さ（秒）。参照の時刻より前の点を引くには、参照の古さ（約 10 分）+ 余裕が要る */
export const HISTORY_KEEP_SEC = 30 * 60;
/** 参照の時刻の前後これ以内（秒）に点があれば、いちばん近い点を使う */
export const HISTORY_NEAR_SEC = 3 * 60;
/** 参照の時刻を挟む 2 点の間隔がこれ以内（秒）なら、線形に補う（/api/warm だけの無人のとき、点は約 5 分おき） */
export const HISTORY_BRACKET_MAX_SEC = 10 * 60;
/** 信頼幅（取引所間の差 + 時刻のずれの不確かさ）がこれを超えたら Not comparable（fast market）。内部単位 1/100 % = 3% */
export const MAX_BAND_BPS = 300;

/** 範囲外が続いた時間（参照の時刻で測る）がこれ以上になって初めて Premium / Discount と表示する。それまでは Watching（指示 28）。
 *  参照価格は約 10 分古い。数分で消えるずれ（先物が先に動き、プールが遅れて追いつく）と、続いている乖離を、1 回の観測では見分けられない */
export const SUSTAIN_SEC = 10 * 60;
/** 観測の記録: 銘柄ごとに直近 24 時間・最大 600 点（メモリ内。第 2 部で広げる前提で最初からこの大きさ） */
export const OBS_KEEP_SEC = 24 * 3600;
export const OBS_MAX_POINTS = 600;
/** 観測の始まりが起動からこの秒数以内なら、「since TruePeg last restarted」を添える（起動で記録が消えるため、実際はもっと前から続いていたかもしれない） */
export const OBS_RESTART_NOTE_SEC = 15 * 60;
/** /api/board の応答に入れる区間の最大件数（新しい順）。応答の大きさの上限 */
export const EPISODES_MAX = 300;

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
