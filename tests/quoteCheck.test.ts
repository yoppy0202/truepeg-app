import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { judge } from "@/lib/band";
import { decideByQuote } from "@/lib/quoteCheck";
import { gapCells, quoteAgeMin } from "@/lib/boardView";
import { verdictLabel } from "@/lib/band";

describe("見積もりでの確かめ（decideByQuote）: 3 通り + 取れないとき", () => {
  const REF = 283.85;
  const band = 30; // ±0.30%
  // MCDx の型: プール価格では −202bps（範囲外）
  it("見積もりの中央が範囲の内側 → in-line（Stale pool price）。% は見積もりの中央と参照の差", () => {
    const q = decideByQuote(-202, band, REF, 282.84, 283.91);
    expect(q.state).toBe("in-line");
    expect(q.midPerShare).toBeCloseTo(283.375, 3);
    expect(q.midDeviationBps).toBeCloseTo((283.375 / REF - 1) * 1e4, 6);
    expect(Math.abs(q.midDeviationBps as number)).toBeLessThanOrEqual(band);
  });
  it("中央が同じ向きに範囲の外 → confirmed", () => {
    const q = decideByQuote(-200, band, REF, 277, 278); // 中央 277.5 = −2.2%
    expect(q.state).toBe("confirmed");
    expect(q.midDeviationBps).toBeLessThan(-band);
    const up = decideByQuote(150, band, REF, 288, 289);
    expect(up.state).toBe("confirmed");
    expect(up.midDeviationBps).toBeGreaterThan(band);
  });
  it("見積もりが取れない（Sell か Buy が null）→ unconfirmed", () => {
    expect(decideByQuote(-200, band, REF, null, 283).state).toBe("unconfirmed");
    expect(decideByQuote(-200, band, REF, 283, null).midDeviationBps).toBeNull();
  });
  it("指示 16 の 6: 中央が範囲の外で、プール価格と逆向き → disagree（判定を出さない。以前は unconfirmed）", () => {
    const d = decideByQuote(-200, band, REF, 290, 291);
    expect(d.state).toBe("disagree");
    expect(d.midDeviationBps).toBeGreaterThan(band);
    expect(decideByQuote(200, band, REF, 270, 271).state).toBe("disagree");
  });
  it("境界: 中央の差がちょうど band なら in-line", () => {
    const edge = REF * (1 + band / 1e4);
    expect(decideByQuote(-200, band, REF, edge, edge).state).toBe("in-line");
  });
});

describe("A: 約定が少ないプールは判定を出さない（理由の文）", () => {
  const ref = { price: 100, min: 99.9, max: 100.1, bandBps: 20, markets: [], components: [], ageSec: 60, nFresh: 5 };
  const base = { deviationBps: -200, reference: ref, changes: { m5: 0, m15: 0, m30: 0, h1: 0 }, lastTrade: "5m" as const, thin: false, old: false };
  it("old なら Not comparable、理由は few recent trades", () => {
    const j = judge({ ...base, old: true });
    expect(j.verdict).toBe("not comparable");
    expect(j.why).toBe("few recent trades: the pool price may be out of date");
    expect(judge(base).verdict).toBe("outside band");
  });
});

// ---- scheduleChecks / applyQuoteChecks（Jupiter を差し替えて） ----
type R = { out: number | null; reason: "insufficient liquidity" | "unavailable" | null };
const jup = vi.hoisted(() => ({ calls: 0, sell: { out: 28_500_000, reason: null } as R, buy: { out: 3_520_000_000, reason: null } as R | null }));
vi.mock("@/lib/jupiter", async (orig) => {
  const real = await orig<typeof import("@/lib/jupiter")>();
  return {
    ...real,
    quoteBackground: async (input: string) => {
      jup.calls++;
      const isSell = input !== real.USDC_MINT;
      return isSell ? jup.sell : jup.buy;
    },
  };
});

describe("確かめの予約・キャッシュ・行への反映", () => {
  const mult = { stored: 1, effective: 1, next: null, effectiveAt: 0, pending: false } as never;
  const target = (ticker: string, reserve: number) => ({ ticker, mint: ticker, poolPrice: 100, decimals: 6, multiplier: mult, reserve });
  const flush = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
  };

  beforeEach(async () => {
    const q = await import("@/lib/quoteCheck");
    q.resetQuoteChecks();
    jup.calls = 0;
  });

  it("最大 6 行（流動性の大きい順）。15 分以内の同じ行はもう呼ばない。15 分たてば取り直す", async () => {
    const q = await import("@/lib/quoteCheck");
    const t0 = Date.now();
    const ts = Array.from({ length: 9 }, (_, i) => target(`T${i}`, 1000 * (i + 1)));
    const picked = q.scheduleChecks(ts, t0);
    expect(picked).toEqual(["T8", "T7", "T6", "T5", "T4", "T3"]);
    await flush();
    expect(jup.calls).toBe(12); // 6 行 × (Sell + Buy)
    expect(q.cachedCheck("T8", Date.now())).toBeDefined();
    q.scheduleChecks(ts, t0 + 1000);
    await flush();
    expect(jup.calls).toBe(12); // キャッシュ内
    expect(q.cachedCheck("T8", Date.now() + 14 * 60_000)).toBeDefined();
    expect(q.cachedCheck("T8", Date.now() + 16 * 60_000)).toBeUndefined(); // 15 分で切れる
  });

  it("失敗（unavailable）はキャッシュしない。経路なしはキャッシュする", async () => {
    const q = await import("@/lib/quoteCheck");
    jup.sell = { out: null, reason: "unavailable" };
    q.scheduleChecks([target("F", 1)], Date.now());
    await flush();
    expect(q.cachedCheck("F")).toBeUndefined();
    jup.sell = { out: null, reason: "insufficient liquidity" };
    jup.buy = { out: null, reason: "insufficient liquidity" };
    q.scheduleChecks([target("N", 1)], Date.now());
    await flush();
    expect(q.cachedCheck("N")).toEqual({ sell: null, buy: null });
    jup.sell = { out: 28_500_000, reason: null };
    jup.buy = { out: 3_520_000_000, reason: null };
  });

  it("背景が譲った（null）ときはキャッシュせず、次の更新でやり直す", async () => {
    const q = await import("@/lib/quoteCheck");
    jup.buy = null;
    q.scheduleChecks([target("D", 1)], Date.now());
    await flush();
    expect(q.cachedCheck("D")).toBeUndefined();
    jup.buy = { out: 3_520_000_000, reason: null };
  });
});

describe("applyQuoteChecks: 行の判定と % の出どころ", () => {
  const mult = { stored: 1, effective: 1, next: null, effectiveAt: 0, pending: false } as never;
  const ref = { price: 100, min: 99.9, max: 100.1, bandBps: 20, markets: [], components: [], ageSec: 60, nFresh: 5 };
  const row = (ticker: string, dev: number, reserve: number) =>
    ({ ticker, mint: ticker, poolPrice: 98, reserveUsd: reserve, multiplier: mult, reference: ref, bandBps: 30, deviationBps: dev, rawDeviationBps: dev, verdict: "outside band", why: null }) as unknown as Record<string, unknown>;
  const infos = (...t: string[]) => new Map(t.map((x) => [x, { decimals: 6, multiplier: null }])) as never;

  beforeEach(async () => {
    (await import("@/lib/quoteCheck")).resetQuoteChecks();
  });

  it("キャッシュが無い行は pending（判定はそのまま）。範囲内の行には触らない", async () => {
    const { applyQuoteChecks } = await import("@/lib/board");
    const rows = [row("A", -200, 1e6), { ...row("B", 5, 1e6), verdict: "in band" }] as never as import("@/lib/types").BoardRow[];
    applyQuoteChecks(rows, infos("A", "B"), Date.now());
    expect(rows[0].quote?.state).toBe("pending");
    expect(rows[0].verdict).toBe("outside band");
    expect(rows[0].deviationBps).toBe(-200);
    expect(rows[1].quote).toBeUndefined();
  });

  it("結果が出たら: in-line は In line（% は見積もりの中央、プール価格の差は poolDeviationBps に残る）、confirmed は % が見積もりの中央", async () => {
    const q = await import("@/lib/quoteCheck");
    const { applyQuoteChecks } = await import("@/lib/board");
    const t = Date.now();
    // 手でキャッシュに入れる代わりに scheduleChecks を通す（Jupiter は上でモック: Sell 28.5 USDC / Buy 3520 raw）
    q.resetQuoteChecks();
    // in-line: 1 株あたり Sell ≒ 99.9・Buy ≒ 100.1 になる値を直接キャッシュへ（decideByQuote の入力）
    const g = globalThis as unknown as { __qcheck: { cache: Map<string, { at: number; sell: number | null; buy: number | null }> } };
    g.__qcheck.cache.set("A", { at: t, sell: 99.9, buy: 100.1 });
    g.__qcheck.cache.set("C", { at: t, sell: 97.4, buy: 97.6 });
    g.__qcheck.cache.set("U", { at: t, sell: null, buy: null });
    g.__qcheck.cache.set("D", { at: t, sell: 104.9, buy: 105.1 }); // プールは −230 なのに見積もりは +500: 逆向き
    const rows = [row("A", -200, 3e6), row("C", -250, 2e6), row("U", -220, 1e6), row("D", -230, 9e5)] as never as import("@/lib/types").BoardRow[];
    applyQuoteChecks(rows, infos("A", "C", "U", "D"), t);
    const [a, c, u, dd] = rows;
    expect(dd.quote?.state).toBe("disagree");
    expect(dd.verdict).toBe("not comparable");
    expect(dd.why).toBe("pool price and quote disagree");
    expect(a.quote?.state).toBe("in-line");
    expect(a.verdict).toBe("in band");
    expect(a.stalePoolPrice).toBe(true);
    expect(a.poolDeviationBps).toBe(-200);
    expect(a.deviationBps).toBeCloseTo(0, 6); // 見積もりの中央 100.0 と参照 100 の差
    expect(c.quote?.state).toBe("confirmed");
    expect(c.verdict).toBe("outside band");
    expect(c.deviationBps).toBeCloseTo((97.5 / 100 - 1) * 1e4, 6); // プール価格の差（−250）ではなく見積もりの中央
    expect(c.poolDeviationBps).toBe(-250);
    expect(u.quote?.state).toBe("unconfirmed");
    // 指示 19 の 1: 見積もりが取れなかった行は Premium / Discount を出さない（Not comparable。% は出ない）
    expect(u.verdict).toBe("not comparable");
    expect(u.why).toBe("quote unavailable: could not confirm the pool price");
    expect(u.poolDeviationBps).toBe(-220); // プール価格の差は詳細用に残る
    expect(verdictLabel(u.verdict, u.deviationBps)).toBe("Not comparable");
    expect(gapCells(u).premium).toBe("—");
  });

  it("7 行目以降は確かめず unconfirmed（Not comparable）", async () => {
    const { applyQuoteChecks } = await import("@/lib/board");
    const names = Array.from({ length: 8 }, (_, i) => `R${i}`);
    const rows = names.map((n, i) => row(n, -200, 1e6 - i)) as never as import("@/lib/types").BoardRow[];
    applyQuoteChecks(rows, infos(...names), Date.now());
    expect(rows.filter((r) => r.quote?.state === "pending")).toHaveLength(6);
    expect(rows.filter((r) => r.quote?.state === "unconfirmed")).toHaveLength(2);
    expect(rows.filter((r) => r.quote?.state === "unconfirmed").every((r) => r.verdict === "not comparable")).toBe(true);
  });
});

// 指示 19 の 2: 更新のたびに「確認中」に戻らない。前回の結果を、経過時間つきで出し続ける
describe("前回の確かめを出し続ける（stale-while-revalidate）", () => {
  const mult = { stored: 1, effective: 1, next: null, effectiveAt: 0, pending: false } as never;
  const ref = { price: 100, min: 99.9, max: 100.1, bandBps: 20, markets: [], components: [], ageSec: 60, nFresh: 5 };
  // 価格を毎回変えても（プール価格・偏差）、キーは銘柄だけなので同じ確かめが使われる
  const row = (ticker: string, dev: number, poolPrice = 98) =>
    ({ ticker, mint: ticker, poolPrice, reserveUsd: 1e6, multiplier: mult, reference: ref, bandBps: 30, deviationBps: dev, rawDeviationBps: dev, verdict: "outside band", why: null }) as unknown as import("@/lib/types").BoardRow;
  const infos = (...t: string[]) => new Map(t.map((x) => [x, { decimals: 6, multiplier: null }])) as never;
  const gl = globalThis as unknown as { __qcheck: { cache: Map<string, { at: number; sell: number | null; buy: number | null }> } };
  const MIN = 60_000;
  const settle = async () => {
    await new Promise((x) => setTimeout(x, 0));
    for (let i = 0; i < 30; i++) await Promise.resolve();
  };

  beforeEach(async () => {
    (await import("@/lib/quoteCheck")).resetQuoteChecks();
    jup.calls = 0;
  });

  it("価格・時刻が更新ごとに変わっても、確かめは銘柄だけで引く（取り直さない）", async () => {
    const { applyQuoteChecks } = await import("@/lib/board");
    const t = Date.now();
    gl.__qcheck.cache.set("A", { at: t, sell: 97.4, buy: 97.6 });
    for (let k = 1; k <= 5; k++) {
      const r = row("A", -250 - k, 98 + k / 100);
      applyQuoteChecks([r], infos("A"), t + k * MIN);
      expect(r.quote?.state).toBe("confirmed");
      expect(r.quote?.ageSec).toBe(k * 60);
    }
    await settle();
    expect(jup.calls).toBe(0);
  });

  it("15 分を超えたら取り直すが、取り直しが済むまでは前回の結果＋経過時間を出す（pending に戻らない）", async () => {
    const { applyQuoteChecks } = await import("@/lib/board");
    const t = Date.now();
    gl.__qcheck.cache.set("A", { at: t - 16 * MIN, sell: 97.4, buy: 97.6 });
    const r = row("A", -250);
    applyQuoteChecks([r], infos("A"), t);
    expect(r.quote?.state).toBe("confirmed"); // Checking quote… ではない
    expect(r.quote?.ageSec).toBe(16 * 60);
    expect(r.deviationBps).toBeCloseTo((97.5 / 100 - 1) * 1e4, 6);
    await settle();
    expect(jup.calls).toBe(2); // 取り直しの Sell + Buy が走った
  });

  it("15 分以内なら取り直さない（呼び出し 0）。前回の結果が無い行だけ pending", async () => {
    const { applyQuoteChecks } = await import("@/lib/board");
    const t = Date.now();
    gl.__qcheck.cache.set("A", { at: t - 14 * MIN, sell: 97.4, buy: 97.6 });
    const a = row("A", -250);
    const b = row("B", -250);
    applyQuoteChecks([a, b], infos("A", "B"), t);
    expect(a.quote?.state).toBe("confirmed");
    expect(b.quote?.state).toBe("pending");
    expect(b.quote?.ageSec).toBeUndefined();
    await settle();
    expect(jup.calls).toBe(2); // B だけ（A は 15 分以内）
  });

  it("60 分を超えた前回の結果は使わない（pending に戻る）", async () => {
    const { applyQuoteChecks } = await import("@/lib/board");
    const t = Date.now();
    gl.__qcheck.cache.set("A", { at: t - 61 * MIN, sell: 97.4, buy: 97.6 });
    const r = row("A", -250);
    applyQuoteChecks([r], infos("A"), t);
    expect(r.quote?.state).toBe("pending");
  });

  it("取り直しに失敗しても、前回の結果は消えない（キャッシュを上書きしない）", async () => {
    const q = await import("@/lib/quoteCheck");
    const t = Date.now();
    gl.__qcheck.cache.set("A", { at: t - 20 * MIN, sell: 97.4, buy: 97.6 });
    const saved = { ...jup.sell };
    jup.sell = { out: null, reason: "unavailable" };
    q.scheduleChecks([{ ticker: "A", mint: "A", poolPrice: 100, decimals: 6, multiplier: mult, reserve: 1 }], t);
    await settle();
    jup.sell = saved;
    expect(q.lastCheck("A", t)?.sell).toBe(97.4);
    expect(q.lastCheck("A", t)?.ageSec).toBe(20 * 60);
  });

  it("経過の分（切り捨て）。経過の無い行は null", () => {
    expect(quoteAgeMin(row("A", -250))).toBeNull();
    expect(quoteAgeMin({ quote: { ageSec: 359 } } as never)).toBe(5);
    expect(quoteAgeMin({ quote: { ageSec: 30 } } as never)).toBe(0);
  });

  it("背景は 1 分 8 回まで: 6 行は 12 回要るので、1 回の更新では 2 行が取れずに残る（確認中が続いた原因の 1 つ）", async () => {
    const q = await import("@/lib/quoteCheck");
    expect(q.QUOTE_CHECK_MAX_ROWS * 2).toBeGreaterThan(q.QUOTE_BG_PER_MIN);
  });
});
