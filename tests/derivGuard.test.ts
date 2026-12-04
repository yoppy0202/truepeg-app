import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_PAGES, fetchDerivativeRows, referencesByRwa, rowKey, type DerivativeRow } from "@/lib/reference";
import { BACKOFF_MS, RefreshCap, SnapshotStore, classifyDerivFailure, fetchSnapshot, type Snapshot } from "@/lib/snapshot";
import { newestSummary } from "@/lib/flow";
import type { UniverseEntry } from "@/lib/types";

const NOW = 1_796_000_000;
const row = (rwa_id: string, market: string, price = 100, vol = 10): DerivativeRow => ({
  rwa_id, market, symbol: "S", price, volume_24h: vol, last_traded_at: NOW - 30, contract_type: "perpetual",
});
/** n 件の行（銘柄 id、市場 id-0..n-1）。1 ページ 250 件 */
const rowsFor = (id: string, n: number, from = 0) => Array.from({ length: n }, (_, i) => row(id, `${id}-${from + i}`, 100 + (from + i) * 0.01, 1000 - (from + i)));

describe("先物の取得: 重複の除去と早い打ち切り", () => {
  it("正常: 最後のページが短ければそこで終わる（8 ページ）。問題なし", async () => {
    const pages = [...Array(7)].map((_, p) => rowsFor("nvidia", 250, p * 250)).concat([rowsFor("nvidia", 24, 1750)]);
    const r = await fetchDerivativeRows(["nvidia"], async (n) => pages[n - 1]);
    expect(r).toMatchObject({ problem: null, pages: 8 });
    expect(r.rows).toHaveLength(1774);
  });

  it("最後のページが短くならず、同じ行を返し続ける応答でも打ち切って参照価格を作る（失敗にしない）", async () => {
    const same = rowsFor("nvidia", 250);
    let calls = 0;
    const r = await fetchDerivativeRows(["nvidia"], async () => (calls++, same));
    // 1 ページ目で 250 件、2 ページ目で新しい行が 0 件 → そこで打ち切り
    expect(r.problem).toBe("stalled");
    expect(calls).toBe(2);
    expect(r.rows).toHaveLength(250);
    const refs = referencesByRwa(r.rows, ["nvidia"], NOW);
    expect(refs.get("nvidia")?.price).toBeGreaterThan(0);
  });

  it("新しい行が 5% 未満しか増えない満杯のページでも打ち切る。5% 以上なら続ける", async () => {
    const p1 = rowsFor("a", 250);
    const p2 = [...rowsFor("a", 240), ...rowsFor("a", 10, 250)]; // 新しい行 10 件 = 4%
    let calls = 0;
    const r = await fetchDerivativeRows(["a"], async (n) => (calls++, n === 1 ? p1 : p2));
    expect(r.problem).toBe("stalled");
    expect(calls).toBe(2);
    const q2 = [...rowsFor("a", 237), ...rowsFor("a", 13, 250)]; // 13 件 = 5.2%
    const pages = [p1, q2, rowsFor("a", 5, 400)];
    const r2 = await fetchDerivativeRows(["a"], async (n) => pages[n - 1]);
    expect(r2).toMatchObject({ problem: null, pages: 3 });
  });

  it("絞り込みが無視された応答（1 ページ目の大半が要求していない rwa_id）は、そこで打ち切って失敗扱い。要求した銘柄の行だけ使う", async () => {
    const mixed = [...rowsFor("other", 230), ...rowsFor("nvidia", 20)];
    let calls = 0;
    const r = await fetchDerivativeRows(["nvidia"], async () => (calls++, mixed));
    expect(r.problem).toBe("filter ignored");
    expect(calls).toBe(1);
    expect(r.rows).toHaveLength(20);
    expect(r.rows.every((x) => x.rwa_id === "nvidia")).toBe(true);
  });

  it("上限のページまで取っても終わらなければ page limit（そこまでの行は返す）", async () => {
    let calls = 0;
    const r = await fetchDerivativeRows(["a"], async (n) => (calls++, rowsFor("a", 250, n * 250)));
    expect(r.problem).toBe("page limit");
    expect(calls).toBe(MAX_PAGES);
  });

  it("行を一意に決める組: market・symbol・rwa_id・contract_type。重複を除いても中央値は変わらない", () => {
    const base = [row("a", "m1", 100, 5), row("a", "m2", 102, 4), row("a", "m3", 104, 3)];
    expect(rowKey(base[0])).toBe("m1|S|a|perpetual");
    const clean = referencesByRwa(base, ["a"], NOW).get("a")!;
    const dup = referencesByRwa([...base, ...base, base[1]], ["a"], NOW).get("a")!;
    expect(dup.price).toBe(clean.price);
    expect(dup.nFresh).toBe(3);
  });

  it("minRows: 行が足りない銘柄は null（推定で埋めない）", () => {
    const rows = [...rowsFor("a", 6), ...rowsFor("b", 2)];
    const refs = referencesByRwa(rows, ["a", "b", "c"], NOW, 5);
    expect(refs.get("a")).not.toBeNull();
    expect(refs.get("b")).toBeNull();
    expect(refs.get("c")).toBeNull();
  });
});

describe("失敗の種別", () => {
  it("値・URL を含まない種別にする", () => {
    expect(classifyDerivFailure(new Error("CoinGecko 502 /derivatives?rwa_ids=secret"))).toBe("http 502");
    expect(classifyDerivFailure(new Error("CoinGecko unreachable"))).toBe("network");
    expect(classifyDerivFailure(new RefreshCap("x"))).toBe("call cap");
    expect(classifyDerivFailure(new Error("???"))).toBe("error");
  });
});

// ---- fetchSnapshot: 先物が取れなくても組は作る / 1 回の更新の上限 ----
const gets = vi.hoisted(() => ({ calls: 0, deriv: null as null | ((n: number) => unknown) }));
vi.mock("@/lib/coingecko", () => ({
  BudgetExceeded: class BudgetExceeded extends Error {},
  callsToday: () => gets.calls,
  dailyLimit: () => 6000,
  cgGet: async (path: string, params: Record<string, string | number>) => {
    gets.calls++;
    if (path.includes("/pools/multi")) return { data: { data: [{ attributes: { address: "P1", base_token_price_usd: "100", reserve_in_usd: "500000" } }] }, stale: false };
    const r = gets.deriv?.(Number(params.page));
    if (r instanceof Error) throw r;
    return { data: r, stale: false };
  },
}));

const entry: UniverseEntry = { ticker: "AAAx", symbol: "AAA", rwaId: "aaa", mint: "M", poolAddress: "P1", poolName: "AAAx / USDC" };

describe("fetchSnapshot", () => {
  beforeEach(() => {
    gets.calls = 0;
    gets.deriv = null;
  });

  it("先物が全滅（502）でも例外にしない: プールは取れ、参照は全部 null、refsState = unavailable", async () => {
    gets.deriv = () => new Error("CoinGecko 502 /derivatives?x=1");
    const s = await fetchSnapshot([entry], NOW * 1000);
    expect(s.pools.P1.price).toBe(100);
    expect(s.refs.aaa).toBeNull();
    expect(s).toMatchObject({ refsState: "unavailable", refsProblem: "http 502" });
  });

  it("先物が正常なら refsState = ok", async () => {
    gets.deriv = (n) => (n === 1 ? rowsFor("aaa", 10) : []);
    const s = await fetchSnapshot([entry], NOW * 1000);
    expect(s.refsState).toBe("ok");
    expect(s.refs.aaa).not.toBeNull();
  });

  it("絞り込みが無視された応答: 要求した銘柄の行が足りなければ Not comparable（partial）。足りていれば作る", async () => {
    gets.deriv = () => [...rowsFor("other", 230), ...rowsFor("aaa", 20)];
    const s = await fetchSnapshot([entry], NOW * 1000);
    expect(s).toMatchObject({ refsState: "partial", refsProblem: "filter ignored" });
    expect(s.refs.aaa).not.toBeNull();
    gets.deriv = () => [...rowsFor("other", 247), ...rowsFor("aaa", 3)];
    expect((await fetchSnapshot([entry], NOW * 1000)).refs.aaa).toBeNull();
  });

  it("1 回の更新の呼び出し上限: 超えたら打ち切る（失敗時に上限で止まる）", async () => {
    gets.deriv = (n) => rowsFor("aaa", 250, n * 250); // 終わらない応答
    const s = await fetchSnapshot([entry], NOW * 1000, { maxCalls: 4 });
    // multi 1 回 + 先物 3 ページで上限 → 打ち切り（4 回で止まる）
    expect(gets.calls).toBe(4);
    expect(s).toMatchObject({ refsState: "unavailable", refsProblem: "call cap" });
  });

  it("既定の上限は 25 回。終わらない応答でも 25 回を超えない", async () => {
    gets.deriv = (n) => rowsFor("aaa", 250, n * 250);
    await fetchSnapshot([entry], NOW * 1000);
    expect(gets.calls).toBeLessThanOrEqual(25);
  });
});

// ---- SnapshotStore: 取り直しの間引き ----
const mkSnap = (state: "ok" | "unavailable", asOf = 1): Snapshot => ({ asOf, pools: {}, refs: { a: state === "ok" ? ({} as never) : null }, refsState: state, refsProblem: state === "ok" ? null : "http 502" });

describe("取り直しの間引き（1 分 → 2 分 → 5 分 → 15 分。成功で戻す）", () => {
  it("間隔の定義", () => {
    expect(BACKOFF_MS).toEqual([60_000, 120_000, 300_000, 900_000]);
  });

  it("前回の組が無いとき: 先物の失敗でも組は返る（unavailable）。間引き中は先物を取りに行かない（skipDerivatives）", async () => {
    const seen: (boolean | undefined)[] = [];
    const store = new SnapshotStore(async (_now, o) => (seen.push(o?.skipDerivatives), mkSnap(o?.skipDerivatives ? "unavailable" : "unavailable")), 1_000);
    const t0 = 10_000_000;
    const r = await store.get(t0);
    expect(r.snap.refsState).toBe("unavailable");
    expect(store.derivStatus()).toMatchObject({ consecutiveFailures: 1, lastFailure: "http 502", nextTryAt: t0 + 60_000 });
    await store.get(t0 + 30_000); // 間引き中: 取りに行かない
    expect(seen).toEqual([false, true]);
    expect(store.derivStatus().consecutiveFailures).toBe(1); // 間引き中の「取りに行かない」は数えない
    await store.get(t0 + 61_000); // 1 分後: 取り直す → 失敗 2 回目、次は 2 分後
    expect(store.derivStatus()).toMatchObject({ consecutiveFailures: 2, nextTryAt: t0 + 61_000 + 120_000 });
    expect(seen).toEqual([false, true, false]);
  });

  it("間隔は 1 → 2 → 5 → 15 分で頭打ち", async () => {
    const store = new SnapshotStore(async () => mkSnap("unavailable"), 1);
    let t = 20_000_000;
    const gaps: number[] = [];
    for (let i = 0; i < 6; i++) {
      await store.get(t);
      gaps.push(store.derivStatus().nextTryAt! - t);
      t = store.derivStatus().nextTryAt! + 1;
    }
    expect(gaps).toEqual([60_000, 120_000, 300_000, 900_000, 900_000, 900_000]);
  });

  it("参照つきの前回の組があるとき: 失敗したら前回の組を stale で返し、間引き中は呼び出しをしない。成功で戻る", async () => {
    let mode: "ok" | "unavailable" = "ok";
    const f = vi.fn(async (now: number) => mkSnap(mode, Math.floor(now / 1000)));
    const store = new SnapshotStore(f, 1_000);
    const t0 = 30_000_000;
    const first = await store.get(t0);
    expect(first.fresh).toBe(true);
    mode = "unavailable";
    const second = await store.get(t0 + 5_000);
    expect(second.fresh).toBe(false);
    expect(second.snap).toBe(first.snap);
    expect(f).toHaveBeenCalledTimes(2);
    // 連打（/api/warm やページの連打）しても、間引き中は呼び出しが増えない
    for (let i = 1; i <= 50; i++) await store.get(t0 + 5_000 + i * 500);
    expect(f).toHaveBeenCalledTimes(2);
    // 1 分後に取り直す。成功すれば連続の失敗は 0 に戻る
    mode = "ok";
    const back = await store.get(t0 + 5_000 + 61_000);
    expect(back.fresh).toBe(true);
    expect(store.derivStatus()).toMatchObject({ consecutiveFailures: 0, lastFailure: null, nextTryAt: null });
    expect(store.derivStatus().lastOkAt).toBe(t0 + 5_000 + 61_000);
  });
});

// ---- 先物が全滅でも一覧が返る ----
vi.mock("@/lib/universe", () => ({
  MIN_RESERVE_USD: 10_000,
  loadUniverse: async () => ({ entries: [entry], skipped: [], ledger: [], stale: false }),
}));
vi.mock("@/lib/solana", () => ({
  effectiveMultiplier: (stored: number) => ({ stored, effective: stored, next: null, effectiveAt: 0, pending: false }),
  fetchMintInfos: async () => new Map([["M", { decimals: 8, multiplier: { stored: 1, effective: 1, next: null, effectiveAt: 0, pending: false } }]]),
}));
vi.mock("@/lib/onchain", () => ({
  getPoolBalances: async () => new Map(),
  verifyingPools: () => new Set(),
  classifyLiquidity: (cg: number | null) => ({ usd: cg, state: "unverified" }),
  valueOnchain: () => null,
}));

describe("先物が取れなくても一覧は出す", () => {
  it("buildBoard: 例外にせず、全銘柄 Not comparable（reference temporarily unavailable）＋注意文", async () => {
    (globalThis as { __snapStore?: unknown }).__snapStore = undefined;
    gets.calls = 0;
    gets.deriv = () => new Error("CoinGecko 502 /derivatives");
    const { buildBoard } = await import("@/lib/board");
    const b = await buildBoard(NOW * 1000);
    expect(b.rows).toHaveLength(1);
    expect(b.rows[0].poolPrice).toBe(100);
    expect(b.rows[0].verdict).toBe("not comparable");
    expect(b.rows[0].why).toBe("reference temporarily unavailable");
    expect(b.refUnavailable).toBe(true);
    expect(b.warnings).toContain("Reference prices are temporarily unavailable. Pool data is shown without a verdict.");
    // 先物が戻れば次の更新で通常に戻る（間引きの 1 分後）
    gets.deriv = (n) => (n === 1 ? rowsFor("aaa", 10) : []);
    const later = await buildBoard(NOW * 1000 + 121_000);
    expect(later.refUnavailable).toBe(false);
    expect(later.rows[0].reference).not.toBeNull();
  });
});

describe("Flow の件数の行", () => {
  const c = (o: Partial<Parameters<typeof newestSummary>[0]>) => ({ h24: 0, d7: 0, atLeast24: false, atLeast7: false, scanned: 0, oldestAgeSec: null, ...o });
  it("すべて 24 時間以内: 取れた件数と一番古いものの経過時間", () => {
    expect(newestSummary(c({ scanned: 40, h24: 40, d7: 40, oldestAgeSec: 59 * 60 }))).toBe("The 40 newest pools were all created in the last 59 minutes.");
    expect(newestSummary(c({ scanned: 40, h24: 40, d7: 40, oldestAgeSec: 5 * 3600 + 10 }))).toBe("The 40 newest pools were all created in the last 6 hours.");
    expect(newestSummary(c({ scanned: 1, h24: 1, d7: 1, oldestAgeSec: 30 }))).toBe("The newest pool was created in the last 1 minute.");
  });
  it("24 時間より古いものが混ざるときだけ「N created in the last 24 hours」", () => {
    expect(newestSummary(c({ scanned: 40, h24: 12, d7: 30, oldestAgeSec: 3 * 86400 }))).toBe("12 created in the last 24 hours.");
    expect(newestSummary(c({ scanned: 40, h24: 12, d7: 30, oldestAgeSec: 10 * 86400 }))).toBe("12 created in the last 24 hours, 30 in the last 7 days.");
  });
  it("取れなかったら空", () => {
    expect(newestSummary(c({}))).toBe("");
  });
});
