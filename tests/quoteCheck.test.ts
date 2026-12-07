import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { judge } from "@/lib/band";
import { decideByQuote } from "@/lib/quoteCheck";
import { gapCells, labelOf, quoteAgeMin, summarizeChecking } from "@/lib/boardView";
import { verdictLabel } from "@/lib/band";
import { LAG_MIN_TOKENS } from "@/lib/params";
import { resetPoolQuotes, seedPoolQuote } from "@/lib/poolQuote";

describe("見積もりでの確かめ（decideByQuote）: 3 通り + 取れないとき", () => {
  const REF = 283.85;
  const band = 30; // ±0.30%
  // MCDx の型: プール価格では −202bps（範囲外）
  it("指示 22・26: Sell も Buy も参照の範囲を越えていない → differ（In line に丸めない）。見積もりの差は midDeviationBps に持つ", () => {
    const q = decideByQuote(band, REF, 282.84, 283.91);
    expect(q.state).toBe("differ");
    expect(q.midPerShare).toBeCloseTo(283.375, 3);
    expect(q.midDeviationBps).toBeCloseTo((283.375 / REF - 1) * 1e4, 6);
    expect(Math.abs(q.midDeviationBps as number)).toBeLessThanOrEqual(band);
  });
  it("指示 26: Buy が参照 ×（1 − 幅）より安い → confirmed（Discount）、Sell が参照 ×（1 + 幅）より高い → confirmed（Premium）。% はその側の差", () => {
    const q = decideByQuote(band, REF, 277, 278); // Buy 278 = −2.1%
    expect(q.state).toBe("confirmed");
    expect(q.decidingBps).toBeCloseTo((278 / REF - 1) * 1e4, 6);
    expect(q.decidingBps).toBeLessThan(-band);
    const up = decideByQuote(band, REF, 288, 289);
    expect(up.state).toBe("confirmed");
    expect(up.decidingBps).toBeCloseTo((288 / REF - 1) * 1e4, 6);
    expect(up.decidingBps).toBeGreaterThan(band);
  });
  it("見積もりが取れない（Sell か Buy が null）→ unconfirmed", () => {
    expect(decideByQuote(band, REF, null, 283).state).toBe("unconfirmed");
    expect(decideByQuote(band, REF, 283, null).midDeviationBps).toBeNull();
  });
  it("指示 26: 中央が範囲の外でも、参照が Sell と Buy の間なら differ（手数料の幅は割高・割安ではない）", () => {
    const d = decideByQuote(band, REF, 280, 292); // 中央 286 = +0.76%（幅の外）だが Sell 280 は参照 283.85 より下
    expect(d.state).toBe("differ");
    expect(d.midDeviationBps).toBeGreaterThan(band);
  });
  it("境界: Sell の差がちょうど band なら differ（範囲内）", () => {
    const edge = REF * (1 + band / 1e4);
    expect(decideByQuote(band, REF, edge, edge).state).toBe("differ");
  });
  it("指示 26: 12/5 13:02 の GOOGLx（プール 256.05・参照 279.07・経路の Sell 278.1 / Buy 278.34）→ differ。プール −8.3%、見積もり −0.3%", () => {
    const ref = 279.07;
    const poolDev = (256.05 / ref - 1) * 1e4;
    const q = decideByQuote(60, ref, 278.1, 278.34); // 中央 278.22
    expect(q.midPerShare).toBeCloseTo(278.22, 6);
    expect(q.state).toBe("differ");
    expect(poolDev).toBeLessThan(-800);
    expect(Math.abs(q.midDeviationBps as number)).toBeLessThan(40);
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

// 指示 22 の表（経路の見積もりだけで判定）を確かめる describe では、Pool quote が「計算できない」状態にする（行に poolAddress が無いので、キーは undefined）。
// Pool quote で判定する行は tests/poolQuoteVerdict.test.ts
const noPoolQuote = () => {
  resetPoolQuotes();
  seedPoolQuote(undefined as unknown as string, { ok: false, fail: { kind: "unsupported-dex", why: "not a Raydium CLMM pool" } });
};

// ---- scheduleChecks / applyQuoteChecks（Jupiter を差し替えて） ----
type R = { out: number | null; reason: "insufficient liquidity" | "unavailable" | null };
const jup = vi.hoisted(() => ({ calls: 0, order: [] as string[], sell: { out: 28_500_000, reason: null } as R, buy: { out: 3_520_000_000, reason: null } as R | null }));
vi.mock("@/lib/jupiter", async (orig) => {
  const real = await orig<typeof import("@/lib/jupiter")>();
  return {
    ...real,
    quoteBackground: async (input: string) => {
      jup.calls++;
      const isSell = input !== real.USDC_MINT;
      jup.order.push(isSell ? input : "USDC");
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

  it("指示 20 の 1: 行数の上限は無い。9 行すべてを列に入れ、流動性の大きい順に 1 行ずつ（Sell + Buy）。15 分以内の同じ行はもう呼ばない", async () => {
    const q = await import("@/lib/quoteCheck");
    jup.order = [];
    const t0 = Date.now();
    const ts = Array.from({ length: 9 }, (_, i) => target(`T${i}`, 1000 * (i + 1)));
    const added = q.scheduleChecks(ts, t0);
    expect(added).toHaveLength(9);
    await flush();
    expect(jup.calls).toBe(18); // 9 行 × (Sell + Buy)
    expect(jup.order.filter((m) => m !== "USDC")).toEqual(["T8", "T7", "T6", "T5", "T4", "T3", "T2", "T1", "T0"]); // Sell の順 = 流動性の大きい順
    expect(q.cachedCheck("T8", Date.now())).toBeDefined();
    q.scheduleChecks(ts, t0 + 1000);
    await flush();
    expect(jup.calls).toBe(18); // キャッシュ内
    expect(q.cachedCheck("T8", Date.now() + 14 * 60_000)).toBeDefined();
    expect(q.cachedCheck("T8", Date.now() + 16 * 60_000)).toBeUndefined(); // 15 分で切れる
  });

  it("実際に試して取れなかった行は、1 分後に 1 回だけ取り直す。それでも取れなければ final（quote unavailable）。試す前・取り直しの待ちの間は final ではない", async () => {
    vi.useFakeTimers();
    try {
      const q = await import("@/lib/quoteCheck");
      jup.sell = { out: null, reason: "unavailable" };
      const t0 = Date.now();
      q.scheduleChecks([target("F", 1)], t0);
      await vi.advanceTimersByTimeAsync(0);
      expect(jup.calls).toBe(2); // 1 回目（Sell + Buy）
      expect(q.failedFinal("F", Date.now())).toBe(false); // 取り直しの待ち（まだ Checking quote…）
      expect(q.cachedCheck("F")).toBeUndefined();
      await vi.advanceTimersByTimeAsync(59_000);
      expect(jup.calls).toBe(2); // 1 分たつまでは取り直さない
      await vi.advanceTimersByTimeAsync(2_000);
      expect(jup.calls).toBe(4); // 取り直し 1 回
      expect(q.failedFinal("F", Date.now())).toBe(true);
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      expect(jup.calls).toBe(4); // それ以上は 15 分たつまで試さない
      q.scheduleChecks([target("F", 1)], Date.now());
      await vi.advanceTimersByTimeAsync(0);
      expect(jup.calls).toBe(4);
      // 15 分たつと、次の取り直しでまた試す
      await vi.advanceTimersByTimeAsync(11 * 60_000);
      expect(q.failedFinal("F", Date.now())).toBe(false);
      q.scheduleChecks([target("F", 1)], Date.now());
      await vi.advanceTimersByTimeAsync(0);
      expect(jup.calls).toBe(6);
    } finally {
      jup.sell = { out: 28_500_000, reason: null };
      vi.useRealTimers();
    }
  });

  it("失敗（unavailable）はキャッシュしない。経路なしはキャッシュする", async () => {
    const q = await import("@/lib/quoteCheck");
    jup.sell = { out: null, reason: "unavailable" };
    q.scheduleChecks([target("F", 1)], Date.now());
    await flush();
    expect(q.cachedCheck("F")).toBeUndefined();
    q.resetQuoteChecks();
    jup.sell = { out: null, reason: "insufficient liquidity" };
    jup.buy = { out: null, reason: "insufficient liquidity" };
    q.scheduleChecks([target("N", 1)], Date.now());
    await flush();
    expect(q.cachedCheck("N")).toEqual({ sell: null, buy: null });
    jup.sell = { out: 28_500_000, reason: null };
    jup.buy = { out: 3_520_000_000, reason: null };
  });

  it("背景が譲った（null）ときは、試していないので失敗にせず（quote unavailable を出さない）、5 秒後に列に戻して続ける", async () => {
    vi.useFakeTimers();
    try {
      const q = await import("@/lib/quoteCheck");
      jup.buy = null;
      q.scheduleChecks([target("D", 1)], Date.now());
      await vi.advanceTimersByTimeAsync(0);
      expect(q.cachedCheck("D")).toBeUndefined();
      expect(q.failedFinal("D", Date.now())).toBe(false);
      jup.buy = { out: 3_520_000_000, reason: null };
      await vi.advanceTimersByTimeAsync(6_000);
      expect(q.cachedCheck("D")).toBeDefined(); // 続きから取れた
      expect(q.failedFinal("D", Date.now())).toBe(false);
    } finally {
      jup.buy = { out: 3_520_000_000, reason: null };
      vi.useRealTimers();
    }
  });

  it("背景の枠（1 分 8 回）: 空いていれば待たない。2 回分に足りなければ、古い呼び出しが 1 分たつまで待つ", async () => {
    const { waitForSlots } = await import("@/lib/jupiter");
    const now = 1_000_000;
    expect(waitForSlots([], now, 2, 8)).toBe(0);
    expect(waitForSlots(Array.from({ length: 6 }, (_, i) => now - 10_000 + i), now, 2, 8)).toBe(0); // 6 + 2 = 8 まで
    // 7 回使った（古い順に now-30s ...）: 2 回分には 1 回足りない → 最も古い 1 件が 1 分たつまで
    const used7 = Array.from({ length: 7 }, (_, i) => now - 30_000 + i * 1000);
    expect(waitForSlots(used7, now, 2, 8)).toBe(used7[0] + 60_000 - now + 50);
    // 8 回使った: 2 回分空くには 2 件が古くなるまで
    const used8 = Array.from({ length: 8 }, (_, i) => now - 30_000 + i * 1000);
    expect(waitForSlots(used8, now, 2, 8)).toBe(used8[1] + 60_000 - now + 50);
    // 1 分より前の呼び出しは数えない
    expect(waitForSlots(Array.from({ length: 8 }, () => now - 61_000), now, 2, 8)).toBe(0);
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
    noPoolQuote();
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

  it("結果が出たら: 範囲内・逆向きは Differ（In line に丸めない。プールの % は deviationBps、見積もりの % は quote.midDeviationBps）、confirmed は % が見積もりの中央", async () => {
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
    g.__qcheck.cache.set("D", { at: t, sell: 99, buy: 103 }); // 中央は +100 だが、参照（100）は Sell と Buy の間: 割高ではない
    const rows = [row("A", -200, 3e6), row("C", -250, 2e6), row("U", -220, 1e6), row("D", -230, 9e5)] as never as import("@/lib/types").BoardRow[];
    applyQuoteChecks(rows, infos("A", "C", "U", "D"), t);
    const [a, c, u, dd] = rows;
    expect(dd.quote?.state).toBe("differ");
    expect(dd.verdict).toBe("differ");
    expect(verdictLabel(dd.verdict, dd.deviationBps)).toBe("Differ");
    expect(dd.deviationBps).toBe(-230); // プールの差のまま
    expect(dd.quote?.midDeviationBps).toBeCloseTo(100, 6);
    expect(a.quote?.state).toBe("differ");
    expect(a.verdict).toBe("differ");
    expect(a.deviationBps).toBe(-200); // 一覧の % はプールのまま（In line に書き換えない）
    expect(a.poolDeviationBps).toBe(-200);
    expect(a.quote?.midDeviationBps).toBeCloseTo(0, 6); // 見積もりの中央 100.0 と参照 100 の差
    expect(labelOf(a)).toBe("Differ");
    expect(summarizeChecking([a, c, u, dd]).differ).toBe(2);
    expect(summarizeChecking([a, c, u, dd]).inLine).toBe(0);
    expect(gapCells(a).premium).toBe("−2.00%");
    expect(c.quote?.state).toBe("confirmed");
    expect(c.verdict).toBe("outside band");
    expect(c.deviationBps).toBeCloseTo((97.6 / 100 - 1) * 1e4, 6); // プール価格の差（−250）ではなく、見積もりの Buy の差（割安 = 参照より安く買える）
    expect(c.poolDeviationBps).toBe(-250);
    expect(u.quote?.state).toBe("unconfirmed");
    // 指示 19 の 1: 見積もりが取れなかった行は Premium / Discount を出さない（Not comparable。% は出ない）
    expect(u.verdict).toBe("not comparable");
    expect(u.why).toBe("quote unavailable: could not confirm the pool price");
    expect(u.poolDeviationBps).toBe(-220); // プール価格の差は詳細用に残る
    expect(verdictLabel(u.verdict, u.deviationBps)).toBe("Not comparable");
    expect(gapCells(u).premium).toBe("—");
  });

  it("指示 20 の 1: 8 行とも、順番が来るまでは pending（Checking quote…）。試していない行に quote unavailable を出さない", async () => {
    const { applyQuoteChecks } = await import("@/lib/board");
    const names = Array.from({ length: 8 }, (_, i) => `R${i}`);
    const rows = names.map((n, i) => row(n, -200, 1e6 - i)) as never as import("@/lib/types").BoardRow[];
    applyQuoteChecks(rows, infos(...names), Date.now());
    expect(rows.filter((r) => r.quote?.state === "pending")).toHaveLength(8);
    expect(rows.filter((r) => r.quote?.state === "unconfirmed")).toHaveLength(0);
    expect(rows.every((r) => r.verdict === "outside band")).toBe(true);
  });

  it("実際に試して取り直しでも取れなかった行（final）だけ unconfirmed → Not comparable", async () => {
    const { applyQuoteChecks } = await import("@/lib/board");
    const gl = globalThis as unknown as { __qcheck: { failures: Map<string, { at: number; final: boolean }> } };
    const now = Date.now();
    gl.__qcheck.failures.set("X", { at: now - 1000, final: true });
    gl.__qcheck.failures.set("Y", { at: now - 1000, final: false }); // 取り直しの待ち
    const rows = [row("X", -200, 2e6), row("Y", -200, 1e6)] as never as import("@/lib/types").BoardRow[];
    applyQuoteChecks(rows, infos("X", "Y"), now);
    expect(rows[0].quote?.state).toBe("unconfirmed");
    expect(rows[0].verdict).toBe("not comparable");
    expect(rows[0].why).toBe("quote unavailable: could not confirm the pool price");
    expect(rows[1].quote?.state).toBe("pending");
    expect(rows[1].verdict).toBe("outside band");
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
    noPoolQuote();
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
    expect(r.deviationBps).toBeCloseTo((97.6 / 100 - 1) * 1e4, 6);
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

  it("参照の遅れの注意: 同じ向きの確認済みが 3 銘柄以上のときだけ。混ざった向きでは出ない。判定は変えない", async () => {
    const { markLagging } = await import("@/lib/boardView");
    const mk = (t: string, dev: number, state = "confirmed", ageSec = 600) =>
      ({ ticker: t, verdict: "outside band", deviationBps: dev, reference: {}, refAgeSec: ageSec, quote: { state } }) as unknown as import("@/lib/types").BoardRow;
    // Discount 3 銘柄 → 出る（N は参照の古さの中央値の分）
    const three = [mk("A", -200, "confirmed", 540), mk("B", -150, "confirmed", 600), mk("C", -300, "confirmed", 660)];
    expect(markLagging(three, 3)).toEqual({ ageMin: 10 });
    expect(three.every((r) => r.refLagging === true)).toBe(true);
    expect(three.every((r) => r.verdict === "outside band" && r.quote?.state === "confirmed")).toBe(true); // 判定は変えない
    // 2 銘柄 → 出ない
    const two = [mk("A", -200), mk("B", -150)];
    expect(markLagging(two, 3)).toBeNull();
    expect(two.some((r) => r.refLagging)).toBe(false);
    // 混ざった向き（Discount 2 + Premium 2）→ 出ない
    const mixed = [mk("A", -200), mk("B", -150), mk("C", 200), mk("D", 250)];
    expect(markLagging(mixed, 3)).toBeNull();
    expect(mixed.some((r) => r.refLagging)).toBe(false);
    // Discount 3 + Premium 1 → Discount の 3 行だけ
    const mixed2 = [mk("A", -200), mk("B", -150), mk("C", -250), mk("D", 250)];
    expect(markLagging(mixed2, 3)).not.toBeNull();
    expect(mixed2.map((r) => !!r.refLagging)).toEqual([true, true, true, false]);
    // 確認済みでない行（in-line・pending・unconfirmed）は数えない
    const notConfirmed = [mk("A", -200), mk("B", -150), mk("C", -250, "pending")];
    expect(markLagging(notConfirmed, 3)).toBeNull();
    expect(LAG_MIN_TOKENS).toBe(3);
  });
});
