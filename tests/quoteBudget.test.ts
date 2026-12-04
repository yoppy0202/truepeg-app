import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 背景は利用者に道を譲る・1 分 8 回（本物の jupiter.ts、fetch だけ差し替え）
describe("背景の見積もりの予算（Jupiter）", () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T12:00:00Z"));
    const { resetGuard } = await import("@/lib/limits");
    resetGuard();
    const j = await import("@/lib/jupiter");
    j.resetBackground();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const ok = () => new Response(JSON.stringify({ outAmount: "1000000" }), { status: 200 });

  it("1 分あたり 8 回まで。9 回目はやらない（null）。1 分たてば再開", async () => {
    const { quoteBackground } = await import("@/lib/jupiter");
    const { QUOTE_BG_PER_MIN } = await import("@/lib/params");
    expect(QUOTE_BG_PER_MIN).toBe(8);
    const f = vi.fn(async () => ok());
    vi.stubGlobal("fetch", f);
    const results: unknown[] = [];
    for (let i = 0; i < QUOTE_BG_PER_MIN + 1; i++) {
      const p = quoteBackground("IN", "OUT", 100 + i);
      await vi.advanceTimersByTimeAsync(2500);
      results.push(await p);
    }
    expect(results.slice(0, 8).every((r) => r !== null)).toBe(true);
    expect(results[8]).toBeNull();
    expect(f).toHaveBeenCalledTimes(8);
    await vi.advanceTimersByTimeAsync(61_000);
    const again = quoteBackground("IN", "OUT", 999);
    await vi.advanceTimersByTimeAsync(2500);
    expect(await again).not.toBeNull();
  });

  it("利用者の見積もりが進行中・直近 10 秒以内なら、背景はやらない（利用者を妨げない）", async () => {
    const { quoteBackground, quoteRaw, backgroundAllowed, BG_YIELD_MS } = await import("@/lib/jupiter");
    vi.stubGlobal("fetch", async () => ok());
    expect(backgroundAllowed()).toBe(true);
    const user = quoteRaw("IN", "OUT", 5); // 利用者
    expect(backgroundAllowed()).toBe(false); // 進行中
    expect(await quoteBackground("IN", "OUT", 6)).toBeNull();
    await vi.advanceTimersByTimeAsync(3000);
    await user;
    expect(backgroundAllowed()).toBe(false); // 終わった直後も譲る
    await vi.advanceTimersByTimeAsync(BG_YIELD_MS);
    expect(backgroundAllowed()).toBe(true);
  });

  it("背景が全体の上限（20 回/分）を変えない: 背景 8 + 利用者のぶんが全体の枠で数えられる", async () => {
    const { quoteBackground, quoteRaw, jupiterStats } = await import("@/lib/jupiter");
    const f = vi.fn(async () => ok());
    vi.stubGlobal("fetch", f);
    const before = jupiterStats().calls;
    for (let i = 0; i < 8; i++) {
      const p = quoteBackground("A", "B", 10 + i);
      await vi.advanceTimersByTimeAsync(2500);
      await p;
    }
    await vi.advanceTimersByTimeAsync(10_001);
    // 利用者の見積もりは 8 回のあとでも通る（全体 20 回/分のうち 12 回の余地）
    const u = quoteRaw("A", "B", 77);
    await vi.advanceTimersByTimeAsync(2500);
    expect((await u).out).toBe(1_000_000);
    expect(jupiterStats().calls - before).toBe(9);
  });
});

