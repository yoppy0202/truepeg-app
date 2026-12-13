// 指示 28 第 1 部: 範囲外が 10 分続いたものだけを Premium / Discount と表示する（それまでは Watching）
import { describe, expect, it } from "vitest";
import { applySustained } from "@/lib/board";
import { labelOf, summarizeChecking } from "@/lib/boardView";
import { PriceHistory } from "@/lib/history";
import { translate } from "@/lib/i18n";
import { OBS_MAX_POINTS, SUSTAIN_SEC } from "@/lib/params";
import { ObsStore, sustainOf, sustainWith, type Obs } from "@/lib/sustain";
import type { BoardRow } from "@/lib/types";

const T0 = 1_796_650_000;
const MIN = 60;
const obs = (t: number, state: Obs["state"], dir: Obs["dir"] = 0, pool = "P"): Obs => ({
  t, state, dir, devBps: state === "na" ? null : dir * 80, bandBps: 40, refPrice: 100, poolAtRef: 100.8, sellBps: null, buyBps: null, why: state === "na" ? "warming up" : null, pool,
});
const START = T0 - 3600; // 起動は 1 時間前（「起動から 15 分以内」に当たらない）

describe("sustainOf: 同じ向きの範囲外が、参照の時刻で 10 分以上続いたら sustained", () => {
  it("範囲外が 1 回だけ → watching（0 分）", () => {
    const s = sustainOf([obs(T0, "out", 1)], START)!;
    expect(s).toMatchObject({ state: "watching", sinceSec: T0, durationSec: 0 });
  });

  it("2 回でも 10 分未満（9 分）→ watching。ちょうど 10 分離れた 2 回 → sustained", () => {
    expect(sustainOf([obs(T0, "out", 1), obs(T0 + 9 * MIN, "out", 1)], START)!.state).toBe("watching");
    const s = sustainOf([obs(T0, "out", 1), obs(T0 + SUSTAIN_SEC, "out", 1)], START)!;
    expect(s).toMatchObject({ state: "sustained", sinceSec: T0, durationSec: 600 });
  });

  it("2 回目より前の範囲外が連続していても、10 分未満なら watching。さかのぼって始まりを探す", () => {
    const xs = [obs(T0, "out", -1), obs(T0 + 4 * MIN, "out", -1), obs(T0 + 8 * MIN, "out", -1), obs(T0 + 12 * MIN, "out", -1)];
    expect(sustainOf(xs.slice(0, 3), START)).toMatchObject({ state: "watching", sinceSec: T0, durationSec: 480 });
    expect(sustainOf(xs, START)).toMatchObject({ state: "sustained", sinceSec: T0, durationSec: 720 });
  });

  it("途中で範囲内に戻ったら数え直し（始まりは範囲内のあとの最初の範囲外）", () => {
    const xs = [obs(T0, "out", 1), obs(T0 + 5 * MIN, "in"), obs(T0 + 10 * MIN, "out", 1), obs(T0 + 15 * MIN, "out", 1)];
    expect(sustainOf(xs, START)).toMatchObject({ state: "watching", sinceSec: T0 + 10 * MIN, durationSec: 300 });
  });

  it("向きが変わったら数え直し（Premium → Discount）", () => {
    const xs = [obs(T0, "out", 1), obs(T0 + 6 * MIN, "out", 1), obs(T0 + 12 * MIN, "out", -1)];
    expect(sustainOf(xs, START)).toMatchObject({ state: "watching", sinceSec: T0 + 12 * MIN, durationSec: 0 });
  });

  it("途中の「比べられなかった回」（na）は数え直しにしない。範囲内ではないので", () => {
    const xs = [obs(T0, "out", 1), obs(T0 + 5 * MIN, "na"), obs(T0 + 11 * MIN, "out", 1)];
    expect(sustainOf(xs, START)).toMatchObject({ state: "sustained", sinceSec: T0 });
  });

  it("最新が範囲外でなければ null（In line・Not comparable に Watching は付けない）", () => {
    expect(sustainOf([obs(T0, "out", 1), obs(T0 + 11 * MIN, "in")], START)).toBeNull();
    expect(sustainOf([obs(T0, "out", 1), obs(T0 + 11 * MIN, "na")], START)).toBeNull();
    expect(sustainOf([], START)).toBeNull();
  });

  it("始まりが起動から 15 分以内なら nearRestart（「since TruePeg last restarted」を添える）", () => {
    expect(sustainOf([obs(T0, "out", 1)], T0 - 10 * MIN)!.nearRestart).toBe(true);
    expect(sustainOf([obs(T0, "out", 1)], T0 - 16 * MIN)!.nearRestart).toBe(false);
  });

  it("sustainWith: 詳細ページ用。一覧の観測 + この画面の判定。別のプールの観測は使わない", () => {
    const past = [obs(T0, "out", 1), obs(T0 + 5 * MIN, "out", 1)];
    expect(sustainWith(past, obs(T0 + 10 * MIN, "out", 1), START)!.state).toBe("sustained");
    expect(sustainWith(past, obs(T0 + 10 * MIN, "out", 1, "Q"), START)!).toMatchObject({ state: "watching", durationSec: 0 });
  });
});

describe("ObsStore: 記録（24 時間・1 銘柄 600 点・メモリ内）", () => {
  it("同じ参照の時刻は置き換える（Pool quote の結果が後から入る）。古い時刻は足さない", () => {
    const s = new ObsStore(START);
    s.record("A", obs(T0, "out", 1));
    s.record("A", obs(T0, "in"));
    s.record("A", obs(T0 - 60, "out", 1));
    expect(s.list("A").map((o) => o.state)).toEqual(["in"]);
  });

  it("対象のプールが替わったら、その銘柄の記録を捨てる（別のプールの観測と混ぜない）", () => {
    const s = new ObsStore(START);
    s.record("A", obs(T0, "out", 1, "P"));
    s.record("A", obs(T0 + 5 * MIN, "out", 1, "P"));
    s.record("A", obs(T0 + 10 * MIN, "out", 1, "Q"));
    expect(s.list("A")).toHaveLength(1);
    expect(sustainOf(s.list("A"), START)).toMatchObject({ state: "watching", sinceSec: T0 + 10 * MIN });
    expect(s.list("A", "P")).toEqual([]);
  });

  it("上限: 24 時間より古い点・600 点を超えた古い点は捨てる", () => {
    const s = new ObsStore(START);
    s.record("A", obs(T0, "in"));
    s.record("A", obs(T0 + 25 * 3600, "in"));
    expect(s.list("A")).toHaveLength(1);
    for (let i = 0; i < OBS_MAX_POINTS + 50; i++) s.record("B", obs(T0 + i * 60, "in"));
    expect(s.list("B")).toHaveLength(OBS_MAX_POINTS);
    expect(s.list("B")[0].t).toBe(T0 + 50 * 60);
  });
});

describe("PriceHistory: 対象のプールが替わったら履歴を捨てる（Warming up からやり直し）", () => {
  it("別のプールの価格と混ざらない", () => {
    const h = new PriceHistory();
    h.record("A", T0, 100, 1, "P");
    h.record("A", T0 + 120, 100.5, 1, "P");
    expect(h.at("A", T0 + 60)).not.toBeNull();
    h.record("A", T0 + 240, 90, 1, "Q"); // 別のプール（価格が違う）
    expect(h.samples("A")).toHaveLength(1);
    expect(h.at("A", T0 + 30)).toBeNull(); // 古いプールの点は無い。新しい点まで 3 分を超える
    expect(h.at("A", T0 + 240)!.price).toBe(90);
  });
});

describe("applySustained: 一覧の行に Watching / Premium / Discount を付ける", () => {
  const row = (ticker: string, verdict: BoardRow["verdict"], dev: number | null, t: number, extra: Partial<BoardRow> = {}): BoardRow =>
    ({
      ticker, mint: ticker, poolAddress: `pool-${ticker}`, verdict, deviationBps: dev, bandBps: 40, comparedAt: t, refAgeSec: 600,
      reference: { price: 100, min: 100, max: 100, bandBps: 20, ageSec: 600, markets: [], components: [], nFresh: 5 }, why: null, quote: undefined, ...extra,
    }) as unknown as BoardRow;

  it("1 回だけの範囲外は Watching（Premium とも Discount とも言わない）。10 分続くと Discount", () => {
    const store = new ObsStore(START);
    const r1 = row("A", "outside band", -80, T0);
    applySustained([r1], T0 + 600, store);
    expect(r1.sustain?.state).toBe("watching");
    expect(labelOf(r1)).toBe("Watching");
    const r2 = row("A", "outside band", -85, T0 + 5 * MIN);
    applySustained([r2], T0 + 900, store);
    expect(labelOf(r2)).toBe("Watching");
    const r3 = row("A", "outside band", -90, T0 + 10 * MIN);
    applySustained([r3], T0 + 1200, store);
    expect(r3.sustain).toMatchObject({ state: "sustained", sinceSec: T0, durationSec: 600 });
    expect(labelOf(r3)).toBe("Discount");
  });

  it("途中で In line に戻ると数え直し。向きが変わっても数え直し", () => {
    const store = new ObsStore(START);
    applySustained([row("A", "outside band", 80, T0)], T0, store);
    applySustained([row("A", "in band", 5, T0 + 6 * MIN)], T0, store);
    const r = row("A", "outside band", 80, T0 + 12 * MIN);
    applySustained([r], T0, store);
    expect(r.sustain).toMatchObject({ state: "watching", sinceSec: T0 + 12 * MIN });
    const f = row("A", "outside band", -80, T0 + 18 * MIN);
    applySustained([f], T0, store);
    expect(f.sustain).toMatchObject({ state: "watching", sinceSec: T0 + 18 * MIN });
  });

  it("In line・Not comparable の行には sustain を付けない。確認中（Checking）の行は記録しない", () => {
    const store = new ObsStore(START);
    const a = row("A", "in band", 5, T0);
    const n = row("B", "not comparable", null, T0, { why: "warming up", comparedAt: null });
    const c = row("C", "outside band", 80, T0, { quote: { state: "pending" } as never });
    applySustained([a, n, c], T0 + 600, store);
    expect(a.sustain).toBeUndefined();
    expect(n.sustain).toBeUndefined();
    expect(c.sustain).toBeUndefined();
    expect(store.list("C")).toEqual([]);
    expect(store.list("B")[0]).toMatchObject({ state: "na", why: "warming up" });
  });

  it("要約とピル: Watching は Premium / Discount / In line に数えず、別に数える", () => {
    const store = new ObsStore(START);
    const w = row("A", "outside band", 80, T0);
    const p = row("B", "outside band", 80, T0 + 10 * MIN);
    applySustained([row("B", "outside band", 80, T0)], T0, store);
    applySustained([w, p], T0, store);
    const s = summarizeChecking([w, p, row("C", "in band", 0, T0)]);
    expect(s).toMatchObject({ watching: 1, premium: 1, inLine: 1, discount: 0 });
  });
});

describe("継続時間と注記の言葉", () => {
  it("英語・日本語", () => {
    expect(translate("en", "sustain.for", { d: translate("en", "dur.min", { n: 25 }) })).toBe("for 25 min");
    expect(translate("en", "sustain.for", { d: translate("en", "dur.hm", { h: 3, m: 10 }) })).toBe("for 3h 10m");
    expect(translate("ja", "sustain.for", { d: translate("ja", "dur.min", { n: 25 }) })).toBe("25分継続");
    expect(translate("en", "watch.note", { t: "12:40", d: "4 min", m: 10 })).toBe("Outside the band since 12:40 UTC (4 min). Shown as a premium or discount once it has lasted 10 minutes.");
    expect(translate("en", "watch.note", { t: "12:40", d: translate("en", "dur.lt1"), m: 10 })).toContain("(<1 min)");
    expect(translate("ja", "watch.note", { t: "12:40", d: "4分", m: 10 })).toBe("12:40 UTC から範囲外です（4分）。10分続いたら、割高・割安として表示します。");
  });
});
