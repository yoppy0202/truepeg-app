import { afterEach, describe, expect, it, vi } from "vitest";
import { dailyLimit } from "@/lib/coingecko";

afterEach(() => vi.unstubAllEnvs());

describe("1 日の呼び出し上限", () => {
  it("開発は 3,000、本番は 12,000", () => {
    vi.stubEnv("CG_DAILY_LIMIT", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(dailyLimit()).toBe(3000);
    vi.stubEnv("NODE_ENV", "production");
    expect(dailyLimit()).toBe(12000);
  });

  it("CG_DAILY_LIMIT で上書きできる（小さい値で動作確認する用）", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CG_DAILY_LIMIT", "5");
    expect(dailyLimit()).toBe(5);
  });

  it("CG_DAILY_LIMIT が数字でない・0 以下なら無視する", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CG_DAILY_LIMIT", "abc");
    expect(dailyLimit()).toBe(12000);
    vi.stubEnv("CG_DAILY_LIMIT", "0");
    expect(dailyLimit()).toBe(12000);
  });
});
