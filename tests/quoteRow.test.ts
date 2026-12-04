import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { classifyFailure, jupiterStats, quoteRaw } from "@/lib/jupiter";
import { resetGuard } from "@/lib/limits";
import { largestWithin } from "@/lib/checks";
import { NO_ROUTE_TEXT, UNAVAILABLE_TEXT, rowFromResponse, rowText } from "@/lib/quoteRow";

const quote = { usd: 10000, side: "sell" as const, usdc: 9900, shares: 100, pricePerShare: 99, costBps: -100, costUsd: -100, impactBps: -50 };

describe("Size ladder の行: 応答の種類ごとの表示", () => {
  it("成功 → ok", () => {
    expect(rowFromResponse(200, { ok: true, quote })).toEqual({ state: "ok", quote, limit: null });
  });
  it("経路なし（流動性不足）→ 失敗ではなく結果: No route at this size", () => {
    const r = rowFromResponse(200, { ok: false, reason: NO_ROUTE_TEXT });
    expect(r).toEqual({ state: "none", limit: null });
    expect(rowText(r.state)).toBe("No route at this size");
  });
  it("Quote unavailable（Jupiter の失敗・通信・時間切れ）→ error: 「Quote unavailable — try again」", () => {
    const r = rowFromResponse(200, { ok: false, reason: "Quote unavailable" });
    expect(r).toEqual({ state: "error", limit: null });
    expect(rowText(r.state)).toBe(UNAVAILABLE_TEXT);
    expect(UNAVAILABLE_TEXT).toBe("Quote unavailable — try again");
  });
  it("429（IP ごとの上限）→ error + 待つ秒数つきの注意", () => {
    expect(rowFromResponse(429, { retryAfterSec: 25 })).toEqual({ state: "error", limit: "Too many requests. Try again in 25 seconds." });
  });
  it("503（全体の上限）→ error + busy の注意", () => {
    expect(rowFromResponse(503, { reason: "busy, try again later" })).toEqual({ state: "error", limit: "TruePeg is busy. Try again in a minute." });
  });
  it("502・本文なしなど → error（取り直せる）", () => {
    expect(rowFromResponse(502, { reason: "x" }).state).toBe("error");
    expect(rowFromResponse(200, null).state).toBe("error");
  });
  it("読み込み中の文言", () => {
    expect(rowText("loading")).toBe("Getting a quote…");
  });
  it("Largest size の計算: 経路なし・取れなかった額は数えない（矛盾しない）", () => {
    const rows = [
      { usd: 1000, label: "", impactBps: -10 },
      { usd: 10_000, label: "", impactBps: null }, // 取れなかった
      { usd: 100_000, label: "", impactBps: null }, // 経路なし
    ];
    expect(largestWithin(rows, "sell")).toBe(1000);
  });
});

describe("Jupiter の失敗の種別（サーバー側の記録）", () => {
  it("HTTP 状態・時間切れ・通信エラー・経路なしを分ける", () => {
    expect(classifyFailure(429, { error: "Rate limit exceeded" }, null)).toBe("http 429");
    expect(classifyFailure(404, {}, null)).toBe("http 4xx");
    expect(classifyFailure(503, {}, null)).toBe("http 5xx");
    expect(classifyFailure(null, null, Object.assign(new Error("x"), { name: "TimeoutError" }))).toBe("timeout");
    expect(classifyFailure(null, null, new TypeError("fetch failed"))).toBe("network");
    expect(classifyFailure(400, { error: "Insufficient liquidity" }, null)).toBe("no route");
    expect(classifyFailure(400, { error: "Could not find any route" }, null)).toBe("no route");
    expect(classifyFailure(200, {}, null)).toBeNull();
  });
});

describe("quoteRaw: 失敗はキャッシュしない・経路なしはキャッシュする・記録に URL を残さない", () => {
  beforeEach(() => {
    resetGuard();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const run = async (p: Promise<unknown>) => {
    await vi.advanceTimersByTimeAsync(3000);
    return p;
  };

  it("500 → unavailable（http 5xx）。同じ入力の次の要求は Jupiter にもう一度聞く", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const f = vi.fn(async () => new Response(JSON.stringify({ error: "boom" }), { status: 500 }));
    vi.stubGlobal("fetch", f);
    const a = await run(quoteRaw("IN1", "OUT1", 111));
    expect(a).toMatchObject({ out: null, reason: "unavailable", why: "http 5xx" });
    f.mockImplementation(async () => new Response(JSON.stringify({ outAmount: "123456" }), { status: 200 }));
    const b = await run(quoteRaw("IN1", "OUT1", 111));
    expect(b).toEqual({ out: 123456, reason: null });
    expect(f).toHaveBeenCalledTimes(2);
    // 記録には種別だけ。URL・ミント・数量を出さない
    const logged = warn.mock.calls.flat().join(" ");
    expect(logged).toContain("http 5xx");
    expect(logged).not.toMatch(/https?:|IN1|OUT1|111/);
  });

  it("経路なしは結果なのでキャッシュする（同じ入力で Jupiter を呼び直さない）", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const f = vi.fn(async () => new Response(JSON.stringify({ error: "Insufficient liquidity" }), { status: 400 }));
    vi.stubGlobal("fetch", f);
    const a = await run(quoteRaw("IN2", "OUT2", 222));
    expect(a).toMatchObject({ out: null, reason: "insufficient liquidity", why: "no route" });
    await quoteRaw("IN2", "OUT2", 222);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("通信エラー・429 も unavailable。種別ごとに数える", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const before = { ...jupiterStats().failed };
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    expect(await run(quoteRaw("IN3", "OUT3", 1))).toMatchObject({ reason: "unavailable", why: "network" });
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 429 }));
    expect(await run(quoteRaw("IN3", "OUT3", 2))).toMatchObject({ reason: "unavailable", why: "http 429" });
    const after = jupiterStats().failed;
    expect((after.network ?? 0) - (before.network ?? 0)).toBe(1);
    expect((after["http 429"] ?? 0) - (before["http 429"] ?? 0)).toBe(1);
  });
});
