// 指示 26: 判定の表（指示 25 の表を置き換える）。「割高」は参照より高く売れること、「割安」は参照より安く買えること。Sell と Buy の中央では決めない
import { beforeEach, describe, expect, it } from "vitest";
import { verdictLabel } from "@/lib/band";
import { applyQuoteChecks } from "@/lib/board";
import { isChecking, labelOf, markLagging, summarizeChecking } from "@/lib/boardView";
import { decideByQuote, resetQuoteChecks } from "@/lib/quoteCheck";
import { resetPoolQuotes, seedPoolQuote, type PoolQuote } from "@/lib/poolQuote";
import { decideByPoolQuote, routedSideInBand } from "@/lib/poolQuoteVerdict";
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

describe("decideByPoolQuote（純粋な表。Sell・Buy で決める）", () => {
  it("Buy が参照 ×（1 − 幅）より安い → discount。% は Buy の差（12/5 13:02 の GOOGLx: Buy 約 257）", () => {
    const d = decideByPoolQuote(BAND, REF, 256.9, 257.3)!;
    expect(d.state).toBe("discount");
    expect(d.decidingBps).toBeCloseTo((257.3 / REF - 1) * 1e4, 6);
    expect(d.decidingBps).toBeLessThan(-770);
  });
  it("Sell が参照 ×（1 + 幅）より高い → premium。% は Sell の差", () => {
    const d = decideByPoolQuote(BAND, REF, 281.5, 283)!;
    expect(d.state).toBe("premium");
    expect(d.decidingBps).toBeCloseTo((281.5 / REF - 1) * 1e4, 6);
  });
  it("HOODx の写真 372（Sell 68.69・Buy 70.13・参照 68.93・幅 0.22%）→ In line。参照は売値と買値の間（中央が +0.70% でも割高にしない）", () => {
    const d = decideByPoolQuote(22, 68.93, 68.69, 70.13)!;
    expect(d.state).toBe("inline");
    expect(d.sellDeviationBps).toBeCloseTo((68.69 / 68.93 - 1) * 1e4, 6); // −0.35%
    expect(d.buyDeviationBps).toBeCloseTo((70.13 / 68.93 - 1) * 1e4, 6); // +1.74%
    expect(d.sellDeviationBps).toBeCloseTo(-34.8, 0);
    expect(d.buyDeviationBps).toBeCloseTo(174.1, 0);
  });
  it("境界: 幅ちょうどは範囲内（inline）。幅を超えたら discount / premium", () => {
    expect(decideByPoolQuote(BAND, REF, REF * (1 - (BAND - 0.001) / 1e4), REF * (1 - (BAND - 0.001) / 1e4))!.state).toBe("inline");
    expect(decideByPoolQuote(BAND, REF, REF * (1 - (BAND + 0.5) / 1e4), REF * (1 - (BAND + 0.5) / 1e4))!.state).toBe("discount");
    expect(decideByPoolQuote(BAND, REF, REF * (1 + (BAND + 0.5) / 1e4), REF * (1 + (BAND + 0.5) / 1e4))!.state).toBe("premium");
  });
  it("Sell と Buy がどちらも参照の同じ側の外でなければ、中央が範囲外でも割高・割安にならない（手数料の幅）", () => {
    // 参照 100・幅 30bps。Sell 98.5・Buy 101.5（手数料 1.5% 相当）→ 中央 100 でも、参照は両側の間
    expect(decideByPoolQuote(30, 100, 98.5, 101.5)!.state).toBe("inline");
    // Sell 99・Buy 103 は、中央 +1% でも参照（100）は Sell と Buy の間
    expect(decideByPoolQuote(30, 100, 99, 103)!.state).toBe("inline");
  });
  it("参照・見積もりが無ければ判定しない（null）", () => {
    expect(decideByPoolQuote(BAND, 0, 1, 1)).toBeNull();
    expect(decideByPoolQuote(BAND, REF, 0, 1)).toBeNull();
  });
  it("経路の見積もりの、判定と同じ側（Premium = Sell、Discount = Buy）が範囲内か（注記の条件）", () => {
    expect(routedSideInBand("discount", BAND, REF, 278.1, 278.34)).toBe(true); // 12/5 の値: Buy 278.34 = −26bps
    expect(routedSideInBand("discount", BAND, REF, 278.1, 257)).toBe(false);
    expect(routedSideInBand("premium", BAND, REF, 278.1, 290)).toBe(true); // Sell 側が範囲内
    expect(routedSideInBand("premium", BAND, REF, 290, 278)).toBe(false);
    expect(routedSideInBand("discount", BAND, REF, 278, null)).toBe(false);
  });
});

describe("decideByQuote（経路の見積もり。Pool quote が計算できない行）", () => {
  it("Sell > 参照 ×（1 + 幅）→ confirmed（Premium）。% は Sell の差", () => {
    const d = decideByQuote(30, 100, 101, 103);
    expect(d.state).toBe("confirmed");
    expect(d.decidingBps).toBeCloseTo(100, 6);
    expect(verdictLabel("outside band", d.decidingBps as number)).toBe("Premium");
  });
  it("Buy < 参照 ×（1 − 幅）→ confirmed（Discount）。% は Buy の差", () => {
    const d = decideByQuote(30, 100, 96, 97);
    expect(d.state).toBe("confirmed");
    expect(d.decidingBps).toBeCloseTo(-300, 6);
    expect(verdictLabel("outside band", d.decidingBps as number)).toBe("Discount");
  });
  it("どちらでもない → differ（In line に書き換えない）。中央が範囲外でも、参照が Sell と Buy の間なら differ", () => {
    expect(decideByQuote(30, 100, 99.9, 100.1).state).toBe("differ");
    expect(decideByQuote(30, 100, 99, 103).state).toBe("differ");
  });
  it("取れない → unconfirmed（Not comparable）", () => {
    expect(decideByQuote(30, 100, null, null).state).toBe("unconfirmed");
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
  it("2: 12/5 13:02 の GOOGLx — Pool quote の Buy が約 257 → Discount（onchain）。% は Buy の差。経路の Buy が範囲内なら注記 routed-closer", () => {
    seedOk("G", 256.9, 257.3);
    seedRouted("G", 278.1, 278.34);
    const r = row("G");
    applyQuoteChecks([r], infos("G"), Date.now());
    expect(r.onchain).toBe(true);
    expect(r.verdict).toBe("outside band");
    expect(labelOf(r)).toBe("Discount");
    expect(r.deviationBps).toBeCloseTo((257.3 / REF - 1) * 1e4, 6);
    expect(r.poolDeviationBps).toBeCloseTo(poolDev, 6);
    expect(r.onchainNote).toBe("routed-closer");
    expect(r.poolQuote?.state).toBe("ok");
    expect(r.poolQuote?.feeRate).toBe(0.0025);
    expect(r.poolQuote?.ticksCrossed).toEqual({ sell: 0, buy: 1 });
    expect(r.poolQuote?.accountsRead).toBe(7);
    expect(r.quote?.state).toBe("differ"); // 経路の見積もりは別の証拠として残る（詳細の 3 枚目のカード）
    expect(isChecking(r)).toBe(false);
  });
  it("2b: 経路の Buy も範囲外なら注記なし", () => {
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
  it("2d: Sell が参照より高い → Premium（onchain）。% は Sell の差", () => {
    seedOk("H", 281.5, 283);
    const r = row("H", 800);
    applyQuoteChecks([r], infos("H"), Date.now());
    expect(r.onchain).toBe(true);
    expect(labelOf(r)).toBe("Premium");
    expect(r.deviationBps).toBeCloseTo((281.5 / REF - 1) * 1e4, 6);
  });
  it("3: 参照が Pool quote の Sell と Buy の間 → In line（注記 between）。プール価格が範囲外でも、割高・割安にしない", () => {
    seedOk("N", 278, 280.5);
    const r = row("N");
    applyQuoteChecks([r], infos("N"), Date.now());
    expect(r.verdict).toBe("in band");
    expect(labelOf(r)).toBe("In line");
    expect(r.onchainNote).toBe("between");
    expect(r.onchain).toBe(true);
    expect(r.poolDeviationBps).toBeCloseTo(poolDev, 6); // プール価格の差は残る
  });
  it("3b: Pool quote が計算できる行では Differ にならない（プール価格と Pool quote の食い違いは普通に起きる）", () => {
    seedOk("O", 290, 292); // 参照より高く売れる → Premium
    const r = row("O");
    applyQuoteChecks([r], infos("O"), Date.now());
    expect(labelOf(r)).toBe("Premium");
    const r2 = row("O2", 300);
    seedOk("O2", 274, 286); // 参照が間
    applyQuoteChecks([r2], infos("O2"), Date.now());
    expect(labelOf(r2)).toBe("In line");
  });
  it("4a: 未対応の DEX → Pool quote は unavailable。経路の Buy が参照より安い → quote-checked の Discount（% は Buy の差）", () => {
    seedPoolQuote("pool-U", { ok: false, fail: { kind: "unsupported-dex", why: "not a Raydium CLMM pool" } });
    seedRouted("U", 256.9, 257.3);
    const r = row("U");
    applyQuoteChecks([r], infos("U"), Date.now());
    expect(r.poolQuote?.state).toBe("unavailable");
    expect(r.poolQuote?.kind).toBe("unsupported-dex");
    expect(r.onchain).toBeUndefined();
    expect(r.quote?.state).toBe("confirmed");
    expect(labelOf(r)).toBe("Discount");
    expect(r.deviationBps).toBeCloseTo((257.3 / REF - 1) * 1e4, 6);
  });
  it("4a2: 未対応の DEX・経路の Sell が参照より高い → quote-checked の Premium（% は Sell の差）", () => {
    seedPoolQuote("pool-V", { ok: false, fail: { kind: "unsupported-dex", why: "not a Raydium CLMM pool" } });
    seedRouted("V", 281.5, 283);
    const r = row("V", 800);
    applyQuoteChecks([r], infos("V"), Date.now());
    expect(labelOf(r)).toBe("Premium");
    expect(r.deviationBps).toBeCloseTo((281.5 / REF - 1) * 1e4, 6);
  });
  it("4b: RPC の失敗（計算できなかった）→ 経路の見積もりの表。参照が Sell と Buy の間 → Differ（In line に書き換えない）", () => {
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
    seedOk("B", 278, 280.5);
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
