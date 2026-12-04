import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetGuard } from "@/lib/limits";
import { WARM_STALE_SEC } from "@/lib/params";
import { needsWarm, shouldWarm } from "@/lib/warm";

describe("/api/warm: 組が 300 秒より古いときだけ更新する", () => {
  it("組がまだ無ければ更新する", () => {
    expect(needsWarm(null, 1_000_000)).toBe(true);
  });
  it("境界: 299 秒は更新しない、300 秒は更新する", () => {
    expect(WARM_STALE_SEC).toBe(300);
    expect(needsWarm(1_000_000 - 299, 1_000_000)).toBe(false);
    expect(needsWarm(1_000_000 - 300, 1_000_000)).toBe(true);
  });
  it("失敗した直後（組が古いまま）は 60 秒は試さない", () => {
    const now = 2_000_000_000;
    expect(shouldWarm(1, now, now - 59_000)).toBe(false);
    expect(shouldWarm(1, now, now - 60_000)).toBe(true);
  });
});

// 連打されても CoinGecko（= buildBoard）の呼び出しが増えないこと
const state = { lastAsOf: null as number | null, builds: 0, fail: false };
vi.mock("@/lib/board", () => ({
  snapshotStore: () => ({ lastAsOf: () => state.lastAsOf }),
  buildBoard: async () => {
    state.builds++;
    if (state.fail) throw new Error("CoinGecko unreachable");
    state.lastAsOf = Math.floor(Date.now() / 1000);
    return { stale: false, asOf: state.lastAsOf };
  },
}));

describe("/api/warm を連打しても呼び出しは増えない", () => {
  beforeEach(() => {
    resetGuard();
    state.lastAsOf = null;
    state.builds = 0;
    state.fail = false;
    (globalThis as { __warmAttempt?: number }).__warmAttempt = undefined;
  });
  // IP を変えて 1 分あたりの制限（60 回）には掛からないようにし、warm 自身の判断だけを見る
  const hit = async (n: number) => {
    const { GET } = await import("@/app/api/warm/route");
    const res: Response[] = [];
    for (let i = 0; i < n; i++) res.push(await GET(new Request("http://localhost/api/warm", { headers: { "x-forwarded-for": `9.9.${Math.floor(i / 50)}.${i % 50}` } })));
    return res;
  };

  it("組が新しければ 200 回叩かれても何も呼ばない", async () => {
    state.lastAsOf = Math.floor(Date.now() / 1000) - 10;
    const res = await hit(200);
    expect(state.builds).toBe(0);
    expect(await res[0].json()).toEqual({ refreshed: false });
  });

  it("組が古くても、200 回叩かれて更新は 1 回だけ（更新後は新しい）", async () => {
    state.lastAsOf = Math.floor(Date.now() / 1000) - 400;
    await hit(200);
    expect(state.builds).toBe(1);
  });

  it("更新が失敗し続けても、200 回叩かれて試すのは 1 回だけ", async () => {
    state.lastAsOf = Math.floor(Date.now() / 1000) - 400;
    state.fail = true;
    const res = await hit(200);
    expect(state.builds).toBe(1);
    expect(res[0].status).toBe(502);
    expect(JSON.stringify(await res[0].json())).not.toMatch(/https?:|CG-/);
  });

  it("同じ IP からの連打は 60 回/分で 429", async () => {
    state.lastAsOf = Math.floor(Date.now() / 1000) - 10;
    const { GET } = await import("@/app/api/warm/route");
    const codes: number[] = [];
    for (let i = 0; i < 62; i++) codes.push((await GET(new Request("http://localhost/api/warm", { headers: { "x-forwarded-for": "4.4.4.4" } }))).status);
    expect(codes.slice(0, 60).every((c) => c === 200)).toBe(true);
    expect(codes[60]).toBe(429);
    expect(state.builds).toBe(0);
  });
});
