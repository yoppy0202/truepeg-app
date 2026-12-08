// 指示 27: 参照価格と「同じ時刻」のプール価格で比べる。履歴の補い方・3 例の型・引き戻し・warming up・幅の上限
import { beforeEach, describe, expect, it } from "vitest";
import { WHY_FAST, WHY_WARMING, judge, verdictLabel } from "@/lib/band";
import { applyQuoteChecks, comparedAtOf, recordHistory } from "@/lib/board";
import { PriceHistory, compareAtRef, pullBackFactor } from "@/lib/history";
import { HISTORY_KEEP_SEC, MAX_BAND_BPS } from "@/lib/params";
import { resetPoolQuotes, seedPoolQuote } from "@/lib/poolQuote";
import { resetQuoteChecks } from "@/lib/quoteCheck";
import type { Snapshot } from "@/lib/snapshot";
import type { BoardRow, Reference } from "@/lib/types";

const T0 = 1_796_650_000; // 任意の基準時刻（unix 秒）
const mkRef = (price: number, ageSec = 600, bandBps = 20): Reference => ({ price, min: price, max: price, bandBps, ageSec, markets: [], components: [], nFresh: 5 });
const hist = (pts: [number, number][], mult = 1, ticker = "X") => {
  const h = new PriceHistory();
  for (const [t, p] of pts) h.record(ticker, t, p, mult);
  return h;
};

describe("履歴からの補い方", () => {
  it("参照の時刻を挟む 2 点があれば線形に補う。不確かさ = 2 点のあいだの動き", () => {
    const h = hist([[T0, 100], [T0 + 120, 102]]);
    const a = h.at("X", T0 + 30)!; // 1/4 の位置
    expect(a.price).toBeCloseTo(100.5, 9);
    expect(a.spreadBps).toBeCloseTo((2 / 100.5) * 1e4, 6);
    expect(a.n).toBe(2);
  });

  it("挟む点が無ければ、前後 3 分以内でいちばん近い点。不確かさ = 近くの点のばらつき", () => {
    const h = hist([[T0 + 100, 100], [T0 + 160, 101]]);
    const a = h.at("X", T0 + 10)!; // どちらも後ろ側（t より前の点が無い）。T0+100 が 90 秒先でいちばん近い
    expect(a.price).toBe(100);
    expect(a.spreadBps).toBeCloseTo((1 / 100) * 1e4, 6);
    // 3 分を超えて離れていれば使わない（null = まだ比べられない）
    expect(h.at("X", T0 - 200)).toBeNull();
    expect(h.at("nobody", T0)).toBeNull();
  });

  it("2 点の間隔が 10 分を超えるときは補わない（遠すぎる点で埋めない）。どちらにも 3 分以内に無ければ null", () => {
    const h = hist([[T0, 100], [T0 + 700, 110]]);
    expect(h.at("X", T0 + 350)).toBeNull();
    expect(h.at("X", T0 + 100)!.price).toBe(100); // 近い点（T0）が 100 秒先
  });

  it("履歴が参照より短いとき（起動直後）: 参照の時刻より前の点が無く、最初の点も 3 分より先なら null（Warming up）", () => {
    const h = hist([[T0 + 600, 100], [T0 + 720, 100.2]]); // 参照の時刻は T0（now = T0+720、参照の古さ 720）
    expect(compareAtRef(h, "X", T0 + 720, 720, 100)).toBeNull();
  });

  it("履歴は 30 分ぶん。古い点は捨てる。同じ（または古い）時刻の点は足さない", () => {
    const h = new PriceHistory();
    h.record("X", T0, 100, 1);
    h.record("X", T0 + HISTORY_KEEP_SEC + 1, 101, 1);
    expect(h.samples("X").map((s) => s.t)).toEqual([T0 + HISTORY_KEEP_SEC + 1]);
    h.record("X", T0 + HISTORY_KEEP_SEC + 1, 999, 1);
    h.record("X", T0, 999, 1);
    expect(h.samples("X")).toHaveLength(1);
    expect(h.samples("X")[0].price).toBe(101);
  });

  it("倍率が変わったら、その銘柄の履歴を捨てる（1 株あたりの値が飛ぶため）", () => {
    const h = new PriceHistory();
    h.record("X", T0, 100, 1);
    h.record("X", T0 + 60, 100, 1);
    h.record("X", T0 + 120, 50, 2);
    expect(h.samples("X")).toHaveLength(1);
    expect(h.at("X", T0 - 100)).toBeNull(); // 倍率が変わる前の点（100）で補わない
  });
});

describe("3 例の型（指示 27）", () => {
  // 参照の時刻 = T0（古さ 600 秒、now = T0 + 600）。履歴は 2 分おき
  const NOW = T0 + 600;
  const pts = (atRef: number, now: number): [number, number][] => [[T0 - 120, atRef], [T0, atRef], [T0 + 120, (atRef + now) / 2], [T0 + 600, now]];

  it("プールと参照が同じ向きに同じだけ動いた → In line（いまのプールは +3.5% 離れて見えても、参照と同じ時刻には重なっていた）", () => {
    const h = hist(pts(100, 103.5)); // プールは参照の時刻 100 → いま 103.5。参照は 100（10 分前の値）
    const c = compareAtRef(h, "X", NOW, 600, 100)!;
    expect(c.deviationBps).toBeCloseTo(0, 6);
    // いまのプールは参照より +3.5% 高い（旧方式ならこれで Premium 側）
    expect((103.5 / 100 - 1) * 1e4).toBeCloseTo(350, 6);
    const j = judge({ reference: mkRef(100), deviationBps: 350, sameTime: { deviationBps: c.deviationBps, spreadBps: c.spreadBps }, thin: false, old: false });
    expect(j.verdict).toBe("in band");
  });

  it("参照と同じ時刻にも離れていた → 外側（Premium / Discount の候補）", () => {
    const up = compareAtRef(hist(pts(104, 104)), "X", NOW, 600, 100)!;
    expect(up.deviationBps).toBeCloseTo(400, 6);
    const j = judge({ reference: mkRef(100), deviationBps: 400, sameTime: { deviationBps: up.deviationBps, spreadBps: up.spreadBps }, thin: false, old: false });
    expect(j.verdict).toBe("outside band");
    expect(verdictLabel(j.verdict, up.deviationBps)).toBe("Premium");
    const down = compareAtRef(hist(pts(96, 96)), "X", NOW, 600, 100)!;
    expect(verdictLabel("outside band", down.deviationBps)).toBe("Discount");
  });

  it("参照の時刻の前後でプール価格が大きく動いていたら、信頼幅が広がる（時刻のずれの不確かさ）", () => {
    const flat = compareAtRef(hist(pts(100, 100)), "X", NOW, 600, 100)!;
    expect(flat.spreadBps).toBeCloseTo(0, 6);
    // 参照の時刻（T0）を挟む 2 点（T0 - 120 と T0 + 120）が 100 → 101 と動いた
    const moving = compareAtRef(hist([[T0 - 120, 100], [T0 + 120, 101], [T0 + 600, 101]]), "X", NOW, 600, 100)!;
    expect(moving.spreadBps).toBeCloseTo((1 / 100.5) * 1e4, 4);
    expect(judge({ reference: mkRef(100), deviationBps: 0, sameTime: { deviationBps: 60, spreadBps: moving.spreadBps }, thin: false, old: false }).verdict).toBe("in band"); // 幅 20 + 99.5 ≥ 60
  });
});

describe("幅の上限・warming up", () => {
  const base = { reference: mkRef(100), deviationBps: 5, thin: false, old: false };
  it("信頼幅が 3% を超えたら Not comparable（fast market）。しきい値は lib/params.ts", () => {
    expect(MAX_BAND_BPS).toBe(300);
    const j = judge({ ...base, sameTime: { deviationBps: 10, spreadBps: MAX_BAND_BPS - 20 + 1 } });
    expect(j).toMatchObject({ verdict: "not comparable", why: WHY_FAST });
    expect(j.bandBps).toBe(301); // 理由の表示のために幅は残す
  });
  it("履歴が無い → Not comparable（warming up）。いまの価格では判定しない", () => {
    expect(judge({ ...base, deviationBps: 900, sameTime: null })).toMatchObject({ verdict: "not comparable", why: WHY_WARMING });
    expect(WHY_WARMING).toBe("warming up");
  });
});

describe("recordHistory", () => {
  const entries = [{ ticker: "AAPLx", symbol: "AAPL", rwaId: "a", mint: "M1", poolAddress: "P1", poolName: "AAPLx / USDC" }];
  const snap = (asOf: number, price: number | null, reserve = 500_000): Snapshot => ({ asOf, pools: { P1: { price, reserve, tradesH1: 10, vol24: 1, changes: { m5: 0, m15: 0, m30: 0, h1: 0 }, lastTrade: "5m" } }, refs: {} });
  const infos = (effective = 2) => new Map([["M1", { decimals: 8, multiplier: { effective, stored: effective, next: null, effectiveAt: 0, pending: false } }]]) as never;

  it("1 株あたり（プール価格 ÷ 倍率）を足す。同じ組を 2 回足しても 1 点", () => {
    const h = new PriceHistory();
    recordHistory(entries, snap(T0, 200), infos(2), h);
    recordHistory(entries, snap(T0, 200), infos(2), h);
    expect(h.samples("AAPLx")).toEqual([{ t: T0, price: 100, mult: 2, pool: "P1" }]);
  });
  it("価格が無い・残高 $10k 未満・倍率が読めない行は足さない", () => {
    const h = new PriceHistory();
    recordHistory(entries, snap(T0, null), infos(), h);
    recordHistory(entries, snap(T0 + 1, 100, 5_000), infos(), h);
    recordHistory(entries, snap(T0 + 2, 100), new Map([["M1", null]]) as never, h);
    expect(h.samples("AAPLx")).toHaveLength(0);
  });
});

describe("comparedAtOf（一覧の上の帯）", () => {
  it("比べられた行の時刻の中央値と、組の時刻の何分前か", () => {
    const rows = [{ comparedAt: T0 }, { comparedAt: T0 + 60 }, { comparedAt: null }, {}] as unknown as BoardRow[];
    expect(comparedAtOf(rows, T0 + 600)).toEqual({ atSec: T0 + 30, agoMin: 10 }); // 570 秒 → 9.5 → 10
    expect(comparedAtOf([{ comparedAt: null }] as unknown as BoardRow[], T0)).toBeNull();
  });
});

describe("見積もり（いまの値）を参照の時刻に引き戻す（Sell_ref = Sell × p_ref ÷ p(取った時刻)）", () => {
  const REF = 100;
  const NOWMS = T0 * 1000 + 600_000;
  const row = (ticker: string): BoardRow =>
    ({
      ticker, mint: ticker, poolAddress: `pool-${ticker}`, poolPrice: 110, reserveUsd: 3e6, multiplier: { stored: 1, effective: 1, next: null, effectiveAt: 0, pending: false },
      reference: mkRef(REF), bandBps: 50, deviationBps: 0, rawDeviationBps: 1000, verdict: "outside band", why: null, poolAtRefPerShare: 100, comparedAt: T0,
    }) as unknown as BoardRow;
  const infos = (...t: string[]) => new Map(t.map((x) => [x, { decimals: 8, multiplier: null }])) as never;
  const q = (sell: number, buy: number) => ({ sellPerShare: sell, buyPerShare: buy, midPerShare: (sell + buy) / 2, feeRate: 0.0025, ticksCrossed: { sell: 0, buy: 0 }, accountsRead: 5, rpcCalls: 1, slot: 1 });
  beforeEach(() => {
    resetQuoteChecks();
    resetPoolQuotes();
  });

  it("pullBackFactor: 取った時刻のプール価格が履歴に無ければ null（使わない）", () => {
    const h = hist([[T0, 100], [T0 + 600, 110]]);
    expect(pullBackFactor(h, "X", 100, T0 + 600)).toBeCloseTo(100 / 110, 9);
    expect(pullBackFactor(h, "X", 100, T0 + 5000)).toBeNull();
  });

  it("プールが参照と一緒に +10% 動いただけ → Pool quote の Sell 110.3・Buy 110.6 は、参照の時刻に引き戻すと +0.27% / +0.55% → 幅 50bps 内で In line。引き戻さなければ Premium になる", () => {
    const h = hist([[T0, 100], [T0 + 600, 110]], 1, "A");
    seedPoolQuote("pool-A", { ok: true, q: q(110.3, 110.6) }, NOWMS);
    const r = row("A");
    applyQuoteChecks([r], infos("A"), NOWMS, h);
    expect(r.poolQuote?.sellPerShare).toBeCloseTo(110.3 * (100 / 110), 9);
    expect(r.poolQuote?.raw?.sellPerShare).toBe(110.3); // ドルの表示用に、引き戻す前の値を残す
    expect(r.verdict).toBe("in band");
    expect(verdictLabel(r.verdict, r.deviationBps)).toBe("In line");
    // 引き戻さない（旧方式）なら Premium だった
    expect((110.3 / REF - 1) * 1e4).toBeGreaterThan(50);
  });

  it("参照と同じ時刻にも離れていた（プールが一定のまま Sell が +5%）→ 引き戻しても Premium（onchain）。% は引き戻した Sell の差", () => {
    const h = hist([[T0, 105], [T0 + 600, 105]], 1, "B");
    const r = { ...row("B"), poolAtRefPerShare: 105 } as BoardRow;
    seedPoolQuote("pool-B", { ok: true, q: q(105.2, 105.6) }, NOWMS);
    applyQuoteChecks([r], infos("B"), NOWMS, h);
    expect(verdictLabel(r.verdict, r.deviationBps)).toBe("Premium");
    expect(r.deviationBps).toBeCloseTo((105.2 / REF - 1) * 1e4, 6);
    expect(r.onchain).toBe(true);
  });

  it("見積もりを取った時刻のプール価格が履歴に無い（古い見積もり）→ 判定に使わず、取り直しを待つ（pending）", () => {
    const h = hist([[T0, 100], [T0 + 600, 110]], 1, "C");
    seedPoolQuote("pool-C", { ok: true, q: q(110.3, 110.6) }, NOWMS - 50 * 60_000); // 50 分前の見積もり
    const r = row("C");
    applyQuoteChecks([r], infos("C"), NOWMS, h);
    expect(r.poolQuote?.state).toBe("pending");
    expect(r.verdict).toBe("outside band");
    expect(r.onchain).toBeUndefined();
  });
});
