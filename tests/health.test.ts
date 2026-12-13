import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dailyLimit } from "@/lib/coingecko";
import { healthReport } from "@/lib/health";
import { SnapshotStore, type Snapshot } from "@/lib/snapshot";

describe("/api/health の中身（外部を呼ばない・キーや URL を出さない）", () => {
  const base = { nowMs: Date.parse("2026-12-04T00:10:00Z"), startedAtMs: Date.parse("2026-12-04T00:00:00Z"), callsToday: 120, dailyLimit: 12_000, poolBalanceRpcCalls: 70, deriv: { lastOkAt: null, consecutiveFailures: 0, lastFailure: null, nextTryAt: null } };

  it("起動直後（組も RPC もまだ無い）は null で返す", () => {
    const h = healthReport({ ...base, snapshotAsOfSec: null, rpcLastOkMs: null });
    expect(h.status).toBe("ok");
    expect(h.uptimeSec).toBe(600);
    expect(h.snapshot).toBeNull();
    expect(h.solanaRpc.lastSuccessAt).toBeNull();
    expect(h.coingecko).toEqual({ callsToday: 120, dailyLimit: 12_000 });
  });

  it("最後の組の時刻と古さ、RPC の最後の成功", () => {
    const asOf = Date.parse("2026-12-04T00:08:00Z") / 1000;
    const h = healthReport({ ...base, snapshotAsOfSec: asOf, rpcLastOkMs: Date.parse("2026-12-04T00:09:30Z") });
    expect(h.snapshot).toEqual({ asOf: "2026-12-04T00:08:00.000Z", ageSec: 120 });
    expect(h.solanaRpc.lastSuccessAt).toBe("2026-12-04T00:09:30.000Z");
    expect(h.solanaRpc.ageSec).toBe(30);
  });

  it("キー・URL・秘密らしい文字列を含めない", () => {
    const json = JSON.stringify(healthReport({ ...base, snapshotAsOfSec: 1, rpcLastOkMs: 1 }));
    expect(json).not.toMatch(/https?:|api[-_]?key|secret|token/i);
  });

  it("組の時刻の読み取りは取得を起こさない（SnapshotStore.lastAsOf）", async () => {
    let calls = 0;
    const snap: Snapshot = { asOf: 1_796_000_000, pools: {}, refs: {} };
    const store = new SnapshotStore(async () => (calls++, snap));
    expect(store.lastAsOf()).toBeNull();
    expect(calls).toBe(0);
    await store.get(1_000);
    expect(store.lastAsOf()).toBe(1_796_000_000);
    store.lastAsOf();
    expect(calls).toBe(1);
  });
});

describe("1 日の呼び出し上限の既定", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("本番は 6,000、開発は 3,000。CG_DAILY_LIMIT で上書き", () => {
    vi.stubEnv("CG_DAILY_LIMIT", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(dailyLimit()).toBe(6_000);
    vi.stubEnv("NODE_ENV", "development");
    expect(dailyLimit()).toBe(3_000);
    vi.stubEnv("CG_DAILY_LIMIT", "500");
    expect(dailyLimit()).toBe(500);
  });
});

describe("render.yaml: 値は書かない", () => {
  const y = readFileSync("render.yaml", "utf8");
  it("ビルド・起動・ヘルスチェック・台数 1", () => {
    expect(y).toContain("buildCommand: npm ci && npm run build");
    expect(y).toContain("startCommand: npm start");
    expect(y).toContain("healthCheckPath: /api/health");
    expect(y).toContain("numInstances: 1");
  });
  it("プランは明記する（省略すると有料が既定になるおそれがあるため）。審査期間（〜12/22）だけ starter、終わったら free に戻す", () => {
    expect(y).toMatch(/^\s+plan: starter\b/m);
  });
  it("秘密の環境変数は名前だけ（sync: false）で、値を持たない", () => {
    for (const k of ["COINGECKO_API_KEY", "SOLANA_RPC_URL", "CG_DAILY_LIMIT"]) {
      expect(y).toMatch(new RegExp(`key: ${k}\\n\\s+sync: false`));
    }
    expect(y).not.toMatch(/CG-[A-Za-z0-9]{6,}|api-key=|helius/i);
  });
});
