import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GLOBAL_LIMITS, IP_LIMITS, Busy, redact, resetGuard, takeGlobal, takeIp } from "@/lib/limits";
import { clientIp, errorResponse } from "@/lib/guard";

const SECRET_URL = "https://mainnet.rpc.example.com/v2/SECRETKEY1234567890?api-key=QUERYSECRET987654";

vi.mock("@/lib/universe", () => ({
  loadUniverse: async () => ({ entries: [{ ticker: "NVDAx", mint: "M", rwaId: "nvidia", poolAddress: "P", poolName: "x" }], skipped: [], ledger: [] }),
}));

beforeEach(() => resetGuard());
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const req = (url: string, ip = "5.5.5.5", init?: RequestInit) => new Request(`http://localhost${url}`, { ...init, headers: { "x-forwarded-for": ip, ...(init?.headers ?? {}) } });

describe("1 IP ごとの制限", () => {
  it("上限の値: 見積もり 6・アドレス 6・その他 60（1 分あたり）", () => {
    expect(IP_LIMITS).toEqual({ quote: 6, address: 6, other: 60 });
  });

  it("7 回目は 429 と待つ秒数。1 分たつと戻る。IP が違えば別の枠", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < 6; i++) expect(takeIp("1.1.1.1", "quote", t0 + i * 1000).ok).toBe(true);
    const r = takeIp("1.1.1.1", "quote", t0 + 6000);
    expect(r).toEqual({ ok: false, retryAfterSec: 54 });
    expect(takeIp("2.2.2.2", "quote", t0 + 6000).ok).toBe(true);
    expect(takeIp("1.1.1.1", "quote", t0 + 60_000).ok).toBe(true);
  });

  it("API ルートが 429 と Retry-After を返す", async () => {
    const { GET } = await import("@/app/api/quote/route");
    const codes: number[] = [];
    let last: Response | null = null;
    for (let i = 0; i < 7; i++) {
      last = await GET(req("/api/quote?token=NVDAx&side=sell&amount=0")); // 入力が不正でも回数に数える
      codes.push(last.status);
    }
    expect(codes).toEqual([400, 400, 400, 400, 400, 400, 429]);
    expect(Number(last!.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await last!.json()).error).toMatch(/Try again in \d+ s/);
  });

  it("IP は、プロキシが付け足した末尾の値だけを信用する（利用者が付けた値では回避できない）", () => {
    const h = (v: string) => new Headers({ "x-forwarded-for": v });
    expect(clientIp(h("5.5.5.5"))).toBe("5.5.5.5");
    expect(clientIp(h("9.9.9.9, 5.5.5.5"))).toBe("5.5.5.5"); // 利用者が 9.9.9.9 と名乗っても、プロキシが見た 5.5.5.5 が使われる
    expect(clientIp(h("9.9.9.9, 8.8.8.8, 5.5.5.5"))).toBe("5.5.5.5");
    expect(clientIp(h("9.9.9.9, 5.5.5.5, 10.0.0.1"), 2)).toBe("5.5.5.5"); // 2 段信用するとき
    expect(clientIp(new Headers())).toBe("unknown");
  });

  it("名乗りを変えても枠は増えない", async () => {
    const { GET } = await import("@/app/api/quote/route");
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) codes.push((await GET(req("/api/quote?side=sell&amount=0", `fake-${i}, 5.5.5.5`))).status);
    expect(codes[6]).toBe(429);
  });
});

describe("1 全体の上限（busy）", () => {
  it("Jupiter: 1 分 20 回まで。超えたら Busy。翌日は戻る", () => {
    const t0 = Date.parse("2026-12-04T10:00:00Z");
    for (let i = 0; i < GLOBAL_LIMITS.jupiter.perMin; i++) takeGlobal("jupiter", t0 + i);
    expect(() => takeGlobal("jupiter", t0 + 100)).toThrow(Busy);
    expect(() => takeGlobal("jupiter", t0 + 61_000)).not.toThrow();
  });

  it("1 日の上限を超えたら、1 分あけても Busy。UTC の日付が変われば戻る", () => {
    const t0 = Date.parse("2026-12-04T00:00:00Z");
    let n = 0;
    for (let m = 0; n < GLOBAL_LIMITS.addressRpc.perDay; m++) {
      for (let i = 0; i < GLOBAL_LIMITS.addressRpc.perMin && n < GLOBAL_LIMITS.addressRpc.perDay; i++, n++) takeGlobal("addressRpc", t0 + m * 61_000 + i);
    }
    expect(() => takeGlobal("addressRpc", t0 + 23 * 3600_000)).toThrow("busy, try again later");
    expect(() => takeGlobal("addressRpc", Date.parse("2026-12-05T00:00:01Z"))).not.toThrow();
  });

  it("Busy は 503 と「busy, try again later」", async () => {
    const r = errorResponse(new Busy());
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: "busy, try again later" });
  });
});

describe("3 入力の検査（外れたら 400。内部の情報は出さない）", () => {
  it("/api/quote: side・amount・ticker", async () => {
    const { GET } = await import("@/app/api/quote/route");
    const bad = [
      "/api/quote?token=NVDAx&side=hold&amount=100",
      "/api/quote?token=NVDAx&side=sell&amount=0.5",
      "/api/quote?token=NVDAx&side=sell&amount=1000001",
      "/api/quote?token=NVDAx&side=sell&amount=abc",
      "/api/quote?token=NVDAx&side=sell",
      "/api/quote?token=FAKEx&side=sell&amount=100",
      "/api/quote?token=..%2F..%2Fetc&side=sell&amount=100",
    ];
    for (const [i, u] of bad.entries()) {
      resetGuard();
      const r = await GET(req(u, `7.7.7.${i}`));
      expect(r.status, u).toBe(400);
      const text = JSON.stringify(await r.json());
      expect(text).not.toMatch(/at \S+ \(|node_modules|[A-Z]:\\|\/Users\//);
    }
  });

  it("/api/check と /api/token: 一覧にない ticker は 400", async () => {
    const check = await import("@/app/api/check/route");
    expect((await check.GET(req("/api/check?token=FAKEx"))).status).toBe(400);
    expect((await check.GET(req("/api/check"))).status).toBe(400);
    const tok = await import("@/app/api/token/[ticker]/route");
    expect((await tok.GET(req("/api/token/FAKEx"), { params: Promise.resolve({ ticker: "FAKEx" }) })).status).toBe(400);
    expect((await tok.GET(req("/api/token/x"), { params: Promise.resolve({ ticker: "a".repeat(40) }) })).status).toBe(400);
  });

  it("/api/holdings: POST だけ。アドレスは本文で受け、不正なら 400（GET は無い）", async () => {
    const mod = await import("@/app/api/holdings/route");
    expect("GET" in mod).toBe(false);
    const post = (body: unknown, raw?: string) => mod.POST(req("/api/holdings", "6.6.6.6", { method: "POST", body: raw ?? JSON.stringify(body) }));
    expect((await post({ address: "not-an-address" })).status).toBe(400);
    expect((await post({ address: 123 })).status).toBe(400);
    expect((await post({}, "{not json")).status).toBe(400);
  });
});

describe("2 キーを URL ごと出さない", () => {
  beforeEach(() => {
    vi.stubEnv("SOLANA_RPC_URL", SECRET_URL);
    vi.stubEnv("COINGECKO_API_KEY", "CG-ABCDEFGHIJKLMNOP1234");
  });
  const leaks = (s: string) => /SECRETKEY|QUERYSECRET|CG-ABCDEF|mainnet\.rpc\.example\.com/.test(s);

  it("RPC への通信エラー（原因に URL を含む例外）は、URL を含まない文言に置き換わる", async () => {
    vi.stubGlobal("fetch", async () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: new Error(`connect ECONNREFUSED ${SECRET_URL}`) });
    });
    const { rpc } = await import("@/lib/solana");
    const e = await rpc("getHealth", []).catch((x: Error) => x);
    expect(e).toBeInstanceOf(Error);
    expect(leaks(String((e as Error).message) + String((e as Error).stack ?? "").split("\n")[0])).toBe(false);
    expect((e as Error).message).toBe("Solana RPC unreachable");
    expect((e as Error & { cause?: unknown }).cause).toBeUndefined();
  });

  it("RPC のエラー応答の文言に URL やキーが混じっても伏せる", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: { message: `bad key for ${SECRET_URL} (QUERYSECRET987654)` } }), { status: 200 }));
    const { rpc } = await import("@/lib/solana");
    const e = (await rpc("getHealth", []).catch((x: Error) => x)) as Error;
    expect(leaks(e.message)).toBe(false);
  });

  it("CoinGecko への通信エラーも同じ（キーはヘッダなので URL には出ないが、原因の文字列は捨てる）", async () => {
    vi.stubGlobal("fetch", async () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: new Error("getaddrinfo ENOTFOUND pro-api.coingecko.com?x_cg_pro_api_key=CG-ABCDEFGHIJKLMNOP1234") });
    });
    const { cgGet } = await import("@/lib/coingecko");
    const e = (await cgGet("/ping", {}, 0).catch((x: Error) => x)) as Error;
    expect(e.message).toBe("CoinGecko unreachable");
    expect(leaks(e.message)).toBe(false);
  });

  it("errorResponse: 応答にもログにも URL・キー・スタックを出さない", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const e = new Error(`request to ${SECRET_URL} failed; key CG-ABCDEFGHIJKLMNOP1234; path C:\\dev\\truepeg\\lib\\x.ts; api-key=QUERYSECRET987654`);
    const r = errorResponse(e);
    const body = JSON.stringify(await r.json());
    expect(r.status).toBe(502);
    expect(leaks(body)).toBe(false);
    expect(body).not.toMatch(/C:|\\\\|\.ts|stack/);
    expect(log).toHaveBeenCalled();
    expect(leaks(log.mock.calls.flat().join(" "))).toBe(false);
  });

  it("redact: URL・環境変数の値・URL の一部（パス・クエリ）・CG- のキーを伏せる", () => {
    const out = redact(`a ${SECRET_URL} b SECRETKEY1234567890 c QUERYSECRET987654 d CG-ABCDEFGHIJKLMNOP1234 e mainnet.rpc.example.com`);
    expect(leaks(out)).toBe(false);
    expect(out).toContain("<url>");
  });

  it("/api/health の応答にキー・URL が無い", async () => {
    const { GET } = await import("@/app/api/health/route");
    const text = await (await GET()).text();
    expect(leaks(text)).toBe(false);
    expect(text).not.toMatch(/https?:\/\//);
  });
});
