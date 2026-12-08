// 観測の記録（メモリ内）と「続いているか」の判定（指示 28）。
// 参照価格は約 10 分古いので、1 回の範囲外では、数分で消えるずれと続いている乖離を見分けられない。
// 同じ時刻の比較の結果を銘柄ごとに残し、同じ向きの範囲外が参照の時刻で 10 分以上続いたものだけを Premium / Discount と表示する。
import { OBS_KEEP_SEC, OBS_MAX_POINTS, OBS_RESTART_NOTE_SEC, SUSTAIN_SEC } from "./params";

/** in = 範囲内 / out = 範囲外（dir: +1 = Premium 側、−1 = Discount 側）/ na = 比べられなかった（理由は why）。確認中（Checking）の行は記録しない */
export type Obs = {
  /** 参照の時刻（unix 秒） */
  t: number;
  state: "in" | "out" | "na";
  dir: 1 | -1 | 0;
  /** 判定に使った差（bps、符号つき。Premium は Sell_ref、Discount は Buy_ref と参照の差）。na は null */
  devBps: number | null;
  bandBps: number | null;
  refPrice: number | null;
  /** 参照の時刻のプール価格（1 株あたり） */
  poolAtRef: number | null;
  /** Pool quote（参照の時刻に引き戻した値）と参照の差（bps）。計算した回だけ */
  sellBps: number | null;
  buyBps: number | null;
  why: string | null;
  /** この観測の対象のプール。替わったらその銘柄の記録を捨てる */
  pool: string;
};

export type Sustain = {
  state: "watching" | "sustained";
  /** 同じ向きの範囲外が始まった参照の時刻 */
  sinceSec: number;
  /** 最新の観測の参照の時刻 − sinceSec */
  durationSec: number;
  /** 始まりが起動から OBS_RESTART_NOTE_SEC 以内（実際はもっと前から続いていたかもしれない） */
  nearRestart: boolean;
};

export class ObsStore {
  private map = new Map<string, Obs[]>();
  /** 記録の始まり（unix 秒）。起動直後かどうかの判定に使う */
  readonly startedAt: number;
  constructor(startedAtSec = Math.floor(Date.now() / 1000)) {
    this.startedAt = startedAtSec;
  }

  /** 観測を足す。同じ参照の時刻なら置き換える（Pool quote の結果が後から入るため）。古い時刻は足さない。プールが替わったら、その銘柄の記録を捨てる。
   *  直近 OBS_KEEP_SEC・最大 OBS_MAX_POINTS（超えたら古いものから捨てる） */
  record(ticker: string, o: Obs): void {
    let xs = this.map.get(ticker) ?? [];
    const last = xs[xs.length - 1];
    if (last && last.pool !== o.pool) xs = [];
    else if (last && o.t < last.t) return;
    else if (last && o.t === last.t) xs = xs.slice(0, -1);
    xs.push(o);
    xs = xs.filter((x) => x.t >= o.t - OBS_KEEP_SEC);
    if (xs.length > OBS_MAX_POINTS) xs = xs.slice(xs.length - OBS_MAX_POINTS);
    this.map.set(ticker, xs);
  }

  list(ticker: string, pool?: string): readonly Obs[] {
    const xs = this.map.get(ticker) ?? [];
    return pool !== undefined && xs.length && xs[xs.length - 1].pool !== pool ? [] : xs;
  }

  tickers(): string[] {
    return [...this.map.keys()];
  }

  clear(): void {
    this.map.clear();
  }
}

/** 最新の観測（obs の末尾）が範囲外のとき、同じ向きの範囲外がいつから続いているかを返す。範囲外でなければ null。
 *  - 同じ向きの範囲外が続く限りさかのぼる。途中の na（比べられなかった回）は飛ばす。範囲内の観測・逆向きの観測で止める（数え直し）
 *  - 続いた時間（参照の時刻で測る）が SUSTAIN_SEC 以上で、観測が 2 回以上 → sustained（Premium / Discount）。届かなければ watching */
export function sustainOf(obs: readonly Obs[], startedAtSec: number): Sustain | null {
  const last = obs[obs.length - 1];
  if (!last || last.state !== "out") return null;
  let first = last;
  let n = 1;
  for (let i = obs.length - 2; i >= 0; i--) {
    const o = obs[i];
    if (o.state === "na") continue;
    if (o.state !== "out" || o.dir !== last.dir) break;
    first = o;
    n++;
  }
  const durationSec = last.t - first.t;
  return {
    state: n >= 2 && durationSec >= SUSTAIN_SEC ? "sustained" : "watching",
    sinceSec: first.t,
    durationSec,
    nearRestart: first.t - startedAtSec <= OBS_RESTART_NOTE_SEC,
  };
}

/** 最新の観測を足した（記録は変えない）記録で判定する。詳細ページ用: 一覧の観測 + この画面の判定 */
export function sustainWith(obs: readonly Obs[], current: Obs, startedAtSec: number): Sustain | null {
  const past = obs.filter((o) => o.pool === current.pool && o.t < current.t);
  return sustainOf([...past, current], startedAtSec);
}

const g = globalThis as unknown as { __obsStore?: ObsStore };
/** 1 プロセスに 1 つ（価格履歴と同じ。render.yaml の numInstances: 1 が前提） */
export function obsStore(): ObsStore {
  return (g.__obsStore ??= new ObsStore());
}
export function resetObsStore(): void {
  g.__obsStore = undefined;
}
