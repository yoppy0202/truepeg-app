import { describe, expect, it, vi } from "vitest";
import { BudgetExceeded } from "@/lib/coingecko";
import { referencesByRwa, type DerivativeRow } from "@/lib/reference";
import { SnapshotStore, asOfLabel, parsePool, type Snapshot } from "@/lib/snapshot";

const snap = (asOf: number, price = 100): Snapshot => ({
  asOf,
  pools: { P: { price, reserve: 200_000, tradesH1: 10, vol24: 1, changes: { m5: 0, m15: 0, m30: 0, h1: 0 }, lastTrade: "5m" } },
  refs: { nvidia: null },
});

describe("同時刻の組", () => {
  it("120 秒以内は取り直さない。超えたら取り直す", async () => {
    const f = vi.fn(async (now: number) => snap(Math.floor(now / 1000)));
    const store = new SnapshotStore(f, 120_000);
    const a = await store.get(1_000_000);
    const b = await store.get(1_000_000 + 119_000);
    expect(f).toHaveBeenCalledTimes(1);
    expect(b.snap.asOf).toBe(a.snap.asOf);
    const c = await store.get(1_000_000 + 121_000);
    expect(f).toHaveBeenCalledTimes(2);
    expect(c.snap.asOf).toBe(1_121);
    expect(c.fresh).toBe(true);
  });

  it("価格と先物は同じ asOf の組で返る（片方だけ古くならない）", async () => {
    const store = new SnapshotStore(async (now) => snap(Math.floor(now / 1000)));
    const r = await store.get(5_000_000);
    expect(r.snap.asOf).toBe(5_000);
    expect(Object.keys(r.snap.pools)).toEqual(["P"]);
    expect(Object.keys(r.snap.refs)).toEqual(["nvidia"]);
  });

  it("同時に呼ばれても取得は 1 回", async () => {
    const f = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 10));
      return snap(1);
    });
    const store = new SnapshotStore(f);
    await Promise.all([store.get(1), store.get(2), store.get(3)]);
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("上限超過・失敗時の返し方", () => {
  it("上限に達したら、最後の組を『◯時◯分時点』つきで返す（例外にしない、値を作らない）", async () => {
    let n = 0;
    const store = new SnapshotStore(async (now) => {
      if (n++ > 0) throw new BudgetExceeded("daily limit 12000 reached");
      return snap(Math.floor(now / 1000), 123.45);
    });
    const first = await store.get(1_796_000_000_000);
    const second = await store.get(1_796_000_000_000 + 300_000);
    expect(second.fresh).toBe(false);
    expect(second.reason).toContain("limit");
    expect(second.snap).toBe(first.snap); // 作り直さず、前回の組そのもの
    expect(second.snap.pools.P.price).toBe(123.45);
    expect(asOfLabel(second.snap.asOf)).toMatch(/^as of \d\d:\d\d UTC$/);
  });

  it("通信エラーでも同じ。最初の 1 回目の失敗だけは例外（返せる組が無い）", async () => {
    const bad = new SnapshotStore(async () => {
      throw new Error("boom");
    });
    await expect(bad.get(1)).rejects.toThrow("boom");

    let n = 0;
    const store = new SnapshotStore(async () => {
      if (n++ > 0) throw new Error("network");
      return snap(1);
    });
    await store.get(0);
    const r = await store.get(1_000_000);
    expect(r.fresh).toBe(false);
    expect(r.reason).toContain("failed");
  });

  it("asOfLabel: UTC の時分", () => {
    expect(asOfLabel(Date.UTC(2026, 11, 3, 6, 8, 37) / 1000)).toBe("as of 06:08 UTC");
  });
});

describe("multi の応答 / 先物のまとめ取り", () => {
  it("直近 1 時間の約定数 = 買い + 売り。transactions が無ければ null（古いと決めつけない）", () => {
    expect(parsePool({ transactions: { h1: { buys: 3, sells: 4 } }, reserve_in_usd: "1000" }).tradesH1).toBe(7);
    expect(parsePool({ transactions: { h1: { buys: 0, sells: 0 } } }).tradesH1).toBe(0);
    expect(parsePool({}).tradesH1).toBeNull();
  });

  it("まとめて取った行を rwa_id ごとに分ける。行の無い銘柄は null", () => {
    const NOW = 1_796_000_000;
    const row = (rwa_id: string, price: number, vol: number): DerivativeRow => ({
      rwa_id, price, volume_24h: vol, last_traded_at: NOW - 30, contract_type: "perpetual", market: `M${price}`, symbol: "S",
    });
    const refs = referencesByRwa([row("nvidia", 150, 5), row("nvidia", 152, 4), row("tesla", 400, 1)], ["nvidia", "tesla", "gamestop"], NOW);
    expect(refs.get("nvidia")?.price).toBe(151);
    expect(refs.get("tesla")?.price).toBe(400);
    expect(refs.get("gamestop")).toBeNull();
    expect(refs.get("nvidia")?.components[0].ageSec).toBe(30);
  });
});
