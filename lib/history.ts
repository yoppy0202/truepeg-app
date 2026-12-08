// プール価格の履歴（メモリ内）: 銘柄ごとの（時刻・1 株あたりのプール価格）。直近 HISTORY_KEEP_SEC ぶん。
// 目的（指示 27）: 参照価格（先物）は約 10 分古い。「いまのプール」と「10 分前の先物」ではなく、参照と同じ時刻のプール価格で比べる。
// 一覧の組み立て（スナップショットを取るたび）に 1 点ずつ足す。同じ時刻の点は足さない。
import { HISTORY_BRACKET_MAX_SEC, HISTORY_KEEP_SEC, HISTORY_NEAR_SEC } from "./params";

export type Sample = { t: number; price: number; /** この点を取ったときの有効な倍率。変わったら履歴を捨てる（倍率の変更で 1 株あたりの値が飛ぶため） */ mult: number; /** 対象のプール（アドレス）。替わったら履歴を捨てる */ pool?: string };

export type AtTime = {
  /** 指定した時刻のプール価格（1 株あたり）。前後の点があれば線形に補った値 */
  price: number;
  /** 指定した時刻の前後の点のあいだでプール価格が動いた幅（bps、対 price）。時刻のずれの不確かさ。前後がそろわないときは近くの点（±HISTORY_NEAR_SEC）のばらつき */
  spreadBps: number;
  /** 使った点の数 */
  n: number;
};

export class PriceHistory {
  private map = new Map<string, Sample[]>();

  /** 点を足す。同じ（または古い）時刻の点は足さない。倍率が前の点と違えば、その銘柄の履歴を捨ててから足す。古い点は捨てる */
  record(ticker: string, t: number, price: number, mult: number, pool?: string): void {
    if (!(price > 0) || !Number.isFinite(t)) return;
    let xs = this.map.get(ticker) ?? [];
    const last = xs[xs.length - 1];
    // 対象のプールが替わったら（夜間に別の DEX へ切り替わるなど、指示 28）、別のプールの価格と混ぜない: 履歴を捨てて Warming up からやり直す
    if (last && pool !== undefined && last.pool !== undefined && last.pool !== pool) xs = [];
    else if (last && t <= last.t) return;
    if (xs.length && xs[xs.length - 1].mult !== mult) xs = [];
    xs.push({ t, price, mult, pool });
    this.map.set(
      ticker,
      xs.filter((x) => x.t >= t - HISTORY_KEEP_SEC),
    );
  }

  samples(ticker: string): readonly Sample[] {
    return this.map.get(ticker) ?? [];
  }

  /** 時刻 t（unix 秒）のプール価格。
   *  - t を挟む 2 点があり、その間隔が HISTORY_BRACKET_MAX_SEC 以内 → 線形に補う。不確かさ = 2 点のあいだの動き
   *  - 無ければ、t から HISTORY_NEAR_SEC（3 分）以内でいちばん近い点。不確かさ = その近くの点のばらつき
   *  - どちらも無ければ null（まだ比べられない = Warming up） */
  at(ticker: string, t: number): AtTime | null {
    const xs = this.samples(ticker);
    if (xs.length === 0) return null;
    let before: Sample | null = null;
    let after: Sample | null = null;
    for (const x of xs) {
      if (x.t <= t) before = x;
      else {
        after = x;
        break;
      }
    }
    if (before && after && after.t - before.t <= HISTORY_BRACKET_MAX_SEC) {
      const w = (t - before.t) / (after.t - before.t);
      const price = before.price * (1 - w) + after.price * w;
      return { price, spreadBps: (Math.abs(after.price - before.price) / price) * 1e4, n: 2 };
    }
    const near = xs.filter((x) => Math.abs(x.t - t) <= HISTORY_NEAR_SEC);
    if (near.length === 0) return null;
    const nearest = near.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
    const ps = near.map((x) => x.price);
    return { price: nearest.price, spreadBps: ((Math.max(...ps) - Math.min(...ps)) / nearest.price) * 1e4, n: near.length };
  }

  /** 時刻 t のプール価格だけ（不確かさは要らないとき）。無ければ null */
  priceAt(ticker: string, t: number): number | null {
    return this.at(ticker, t)?.price ?? null;
  }

  clear(): void {
    this.map.clear();
  }
}

const g = globalThis as unknown as { __priceHistory?: PriceHistory };
/** 1 プロセスに 1 つ（スナップショットのキャッシュと同じ。render.yaml の numInstances: 1 が前提） */
export function priceHistory(): PriceHistory {
  return (g.__priceHistory ??= new PriceHistory());
}
export function resetPriceHistory(): void {
  priceHistory().clear();
}

/** 参照価格と同じ時刻（スナップショットの時刻 − 参照の古さ）のプール価格で比べる。履歴が足りなければ null（Warming up） */
export function compareAtRef(
  hist: PriceHistory,
  ticker: string,
  snapAsOfSec: number,
  refAgeSec: number,
  refPrice: number,
): { atSec: number; poolAtRef: number; deviationBps: number; spreadBps: number } | null {
  const atSec = snapAsOfSec - refAgeSec;
  const a = hist.at(ticker, atSec);
  if (!a || !(refPrice > 0)) return null;
  return { atSec, poolAtRef: a.price, deviationBps: (a.price / refPrice - 1) * 1e4, spreadBps: a.spreadBps };
}

/** 引き戻しの倍率 k = p_ref ÷ p(見積もりを取った時刻)。Sell_ref = Sell × k（Buy・中央も同じ）。見積もりを取った時刻のプール価格が履歴に無ければ null */
export function pullBackFactor(hist: PriceHistory, ticker: string, poolAtRef: number, quoteAtSec: number): number | null {
  const p = hist.priceAt(ticker, quoteAtSec);
  return p !== null && p > 0 && poolAtRef > 0 ? poolAtRef / p : null;
}
