// 指示 25: 判定の表（指示 22 の表を置き換える）の各行。Pool quote（プールの状態から計算）で判定する行・計算できない行
import { beforeEach, describe, expect, it } from "vitest";
import { verdictLabel } from "@/lib/band";
import { applyQuoteChecks } from "@/lib/board";
import { isChecking, labelOf, markLagging, summarizeChecking } from "@/lib/boardView";
import { resetQuoteChecks } from "@/lib/quoteCheck";
import { resetPoolQuotes, seedPoolQuote, type PoolQuote } from "@/lib/poolQuote";
import { decideByPoolQuote, routedInBand } from "@/lib/poolQuoteVerdict";
import type { BoardRow } from "@/lib/types";

// 12/5 13:02 UTC の GOOGLx: プール 256.05・参照 279.07・範囲 ±60bps・経路の見積もりの中央 278.22
const REF = 279.07;
const BAND = 60;
const POOL = 256.05;
const poolDev = (POOL / REF - 1) * 1e4;
const ref = { price: REF, min: REF * 0.997, max: REF * 1.003, bandBps: BAND, markets: [], components: [], ageSec: 60, nFresh: 5 };
const mult = { stored: 1, effective: 1, next: null, effectiveAt: 0, pending: false } as never;
const row = (ticker: string, dev = poolDev, verdict = "outside band"): BoardRow =>
  ({ ticker, mint: ticker, poolAddress: `pool-${ticker}`, poolPrice: POOL, reserveUsd: 3e6, multiplier: mult, reference: ref, bandBps: BAND, deviationBps: dev, rawDeviationBps: dev, verdict, why: null }) as unknown as BoardRow;
const infos = (...t: string[]) => new Map(t.map((x) => [x, { decimals: 8, multiplier: null }])) as never;
const q = (sell: number, buy: number): PoolQuote => ({ sellPerShare: sell, buyPerShare: buy, midPerShare: (sell + buy) / 2, feeRate: 0.0025, ticksCrossed: { sell: 0, buy: 1 }, accountsRead: 7, rpcCalls: 2, slot: 1 });
const seedOk = (ticker: string, sell: number, buy: number, at = Date.now()) => seedPoolQuote(`pool-${ticker}`, { ok: true, q: q(sell, buy) }, at);
const seedRouted = (ticker: string, sell: number, buy: number, at = Date.now()) => {
  const g = globalThis as unknown as { __qcheck: { cache: Map<string, { at: number; sell: number | null; buy: number | null }> } };
  g.__qcheck.cache.set(ticker, { at, sell, buy });
};

beforeEach(() => {
  resetQuoteChecks();
  resetPoolQuotes();
});

describe("decideByPoolQuote（純粋な表）", () => {
  it("同じ側に範囲外 → confirmed。% は Pool quote の差", () => {
    const d = decideByPoolQuote(poolDev, BAND, REF, 256.9, 257.3)!;
    expect(d.state).toBe("confirmed");
    expect(d.midDeviationBps).toBeCloseTo(((256.9 + 257.3) / 2 / REF - 1) * 1e4, 6);
    expect(d.midDeviationBps).toBeLessThan(-700);
  });
  it("範囲内 → inline。範囲の端（band の内側の境界）も範囲内。外側は confirmed", () => {
    expect(decideByPoolQuote(poolDev, BAND, REF, 278.9, 279.3)!.state).toBe("inline");
    expect(decideByPoolQuote(poolDev, BAND, REF, REF * (1 - (BAND + 0.5) / 1e4), REF * (1 - (BAND + 0.5) / 1e4))!.state).toBe("confirmed");
    const edge = REF * (1 - (BAND - 0.001) / 1e4);
    expect(decideByPoolQuote(poolDev, BAND, REF, edge, edge)!.state).toBe("inline");
  });
  it("逆側に範囲外 → differ（表に無い組み合わせ。どちらにも丸めない）", () => {
    expect(decideByPoolQuote(poolDev, BAND, REF, 290, 292)!.state).toBe("differ");
  });
  it("参照・見積もりが無ければ判定しない（null）", () => {
    expect(decideByPoolQuote(poolDev, BAND, 0, 1, 1)).toBeNull();
    expect(decideByPoolQuote(poolDev, BAND, REF, 0, 1)).toBeNull();
  });
  it("経路の見積もりが範囲内か（注記の条件）", () => {
    expect(routedInBand(BAND, REF, 278.1, 278.34)).toBe(true); // 12/5 の値: 中央 278.22 = −31bps
    expect(routedInBand(BAND, REF, 256, 257)).toBe(false);
    expect(routedInBand(BAND, REF, null, 278)).toBe(false);
  });
});

describe("一覧の行（applyQuoteChecks）: 判定の表", () => {
  it("1: プール価格が範囲内 → 何もしない（In line のまま。Pool quote も経路の見積もりも取らない）", () => {
    const r = row("IN", 5, "in band");
    applyQuoteChecks([r], infos("IN"), Date.now());
    expect(r.verdict).toBe("in band");
    expect(r.poolQuote).toBeUndefined();
    expect(r.quote).toBeUndefined();
    expect(r.onchain).toBeUndefined();
  });
  it("2: 12/5 13:02 の GOOGLx — Pool quote が −8% → Discount（onchain）。% は Pool quote の差。経路の見積もりが範囲内なら注記 routed-closer", () => {
    seedOk("G", 256.9, 257.3); // Pool quote の中央 257.1 = −7.87%
    seedRouted("G", 278.1, 278.34);
    const r = row("G");
    applyQuoteChecks([r], infos("G"), Date.now());
    expect(r.onchain).toBe(true);
    expect(r.verdict).toBe("outside band");
    expect(labelOf(r)).toBe("Discount");
    expect(r.deviationBps).toBeCloseTo((257.1 / REF - 1) * 1e4, 6);
    expect(r.deviationBps).toBeLessThan(-780);
    expect(r.poolDeviationBps).toBeCloseTo(poolDev, 6);
    expect(r.onchainNote).toBe("routed-closer");
    expect(r.poolQuote?.state).toBe("ok");
    expect(r.poolQuote?.feeRate).toBe(0.0025);
    expect(r.poolQuote?.ticksCrossed).toEqual({ sell: 0, buy: 1 });
    expect(r.poolQuote?.accountsRead).toBe(7);
    expect(r.quote?.state).toBe("differ"); // 経路の見積もりは別の証拠として残る（詳細の 3 枚目のカード）
    expect(isChecking(r)).toBe(false);
  });
  it("2b: 経路の見積もりも範囲外なら注記なし", () => {
    seedOk("G", 256.9, 257.3);
    seedRouted("G", 256.0, 257.0);
    const r = row("G");
    applyQuoteChecks([r], infos("G"), Date.now());
    expect(r.onchainNote).toBeUndefined();
    expect(labelOf(r)).toBe("Discount");
  });
  it("2c: 経路の見積もりがまだ無くても、Pool quote で判定する（Checking quote… にしない）", () => {
    seedOk("G", 256.9, 257.3);
    const r = row("G");
    applyQuoteChecks([r], infos("G"), Date.now());
    expect(labelOf(r)).toBe("Discount");
    expect(r.onchain).toBe(true);
    expect(isChecking(r)).toBe(false);
    expect(r.onchainNote).toBeUndefined();
  });
  it("3: Pool quote が参照に近い → In line（注記 printed-away）。% は Pool quote の差", () => {
    seedOk("N", 278.9, 279.3); // 中央 279.1 = +1bps
    const r = row("N");
    applyQuoteChecks([r], infos("N"), Date.now());
    expect(r.verdict).toBe("in band");
    expect(labelOf(r)).toBe("In line");
    expect(r.onchainNote).toBe("printed-away");
    expect(r.onchain).toBe(true);
    expect(r.deviationBps).toBeCloseTo((279.1 / REF - 1) * 1e4, 6);
    expect(r.poolDeviationBps).toBeCloseTo(poolDev, 6); // プール価格の差は残る
  });
  it("3b: Pool quote が逆側に範囲外 → Differ（onchain）", () => {
    seedOk("O", 290, 292);
    const r = row("O");
    applyQuoteChecks([r], infos("O"), Date.now());
    expect(r.verdict).toBe("differ");
    expect(labelOf(r)).toBe("Differ");
    expect(r.onchain).toBe(true);
  });
  it("4a: 未対応の DEX → Pool quote は unavailable。指示 22 の表（経路の見積もりが同じ側 → quote-checked の Discount）", () => {
    seedPoolQuote("pool-U", { ok: false, fail: { kind: "unsupported-dex", why: "not a Raydium CLMM pool" } });
    seedRouted("U", 256.9, 257.3);
    const r = row("U");
    applyQuoteChecks([r], infos("U"), Date.now());
    expect(r.poolQuote?.state).toBe("unavailable");
    expect(r.poolQuote?.kind).toBe("unsupported-dex");
    expect(r.onchain).toBeUndefined();
    expect(r.quote?.state).toBe("confirmed");
    expect(labelOf(r)).toBe("Discount");
  });
  it("4b: RPC の失敗（計算できなかった）→ 指示 22 の表。経路の見積もりが範囲内 → Differ", () => {
    seedPoolQuote("pool-F", { ok: false, fail: { kind: "failed", why: "Solana RPC 429" } });
    seedRouted("F", 278.1, 278.34);
    const r = row("F");
    applyQuoteChecks([r], infos("F"), Date.now());
    expect(r.poolQuote?.kind).toBe("failed");
    expect(r.verdict).toBe("differ");
    expect(r.onchain).toBeUndefined();
  });
  it("4c: どちらも取れない（試して取り直しでも）→ Not comparable（quote unavailable）", () => {
    seedPoolQuote("pool-X", { ok: false, fail: { kind: "unsupported-dex", why: "not a Raydium CLMM pool" } });
    const g = globalThis as unknown as { __qcheck: { failures: Map<string, { at: number; final: boolean }> } };
    g.__qcheck.failures.set("X", { at: Date.now() - 1000, final: true });
    const r = row("X");
    applyQuoteChecks([r], infos("X"), Date.now());
    expect(r.verdict).toBe("not comparable");
  });
  it("5: Pool quote がまだ無い（順番待ち）→ pending（Checking quote…）。経路の見積もりが先に出ていても、Pool quote を待つ", () => {
    seedRouted("P", 256.9, 257.3);
    const r = row("P");
    applyQuoteChecks([r], infos("P"), Date.now());
    expect(r.poolQuote?.state).toBe("pending");
    expect(r.quote?.state).toBe("pending");
    expect(r.verdict).toBe("outside band");
    expect(isChecking(r)).toBe(true);
  });
  it("6: 前回の Pool quote を、10 分を超えても（60 分まで）経過時間つきで使い続ける。60 分を超えたら使わず、pending に戻る", () => {
    const now = Date.now();
    seedOk("S", 256.9, 257.3, now - 25 * 60_000);
    const r = row("S");
    applyQuoteChecks([r], infos("S"), now);
    expect(r.onchain).toBe(true);
    expect(r.poolQuote?.ageSec).toBe(25 * 60);
    const r2 = row("S");
    applyQuoteChecks([r2], infos("S"), now + 50 * 60_000);
    expect(r2.poolQuote?.state).toBe("pending");
  });
  it("ピルの数え方: onchain の行は Discount / In line に数える（checking にしない）。pending の行だけ checking", () => {
    seedOk("A", 256.9, 257.3);
    seedOk("B", 278.9, 279.3);
    const rows = [row("A"), row("B"), row("C")];
    applyQuoteChecks(rows, infos("A", "B", "C"), Date.now());
    const s = summarizeChecking(rows);
    expect(s).toMatchObject({ total: 3, discount: 1, inLine: 1, checking: 1, differ: 0 });
  });
  it("参照が遅れているかもしれない注意: onchain の Discount も、quote-checked と同じ種類の証拠として数える（3 銘柄以上）", () => {
    const rows = ["A", "B", "C"].map((t) => {
      seedOk(t, 256.9, 257.3);
      return row(t);
    });
    applyQuoteChecks(rows, infos("A", "B", "C"), Date.now());
    expect(markLagging(rows, 3)).not.toBeNull();
    expect(rows.every((r) => r.refLagging)).toBe(true);
  });
  it("判定ラベルは onchain でも既存の語（Premium / Discount / In line / Differ）。onchain の印は別のフィールド", () => {
    expect(verdictLabel("outside band", -787)).toBe("Discount");
    expect(verdictLabel("in band", 1)).toBe("In line");
  });
});
