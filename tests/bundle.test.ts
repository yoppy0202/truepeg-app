import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

// scripts/check-bundle.mjs の検出力: 作り物のビルド出力で、キーが入っていれば NG・無ければ OK になること
let dir = "";
afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

function run(js: string, env: Record<string, string> = {}) {
  dir = mkdtempSync(join(tmpdir(), "bundle-"));
  mkdirSync(join(dir, "static", "chunks"), { recursive: true });
  mkdirSync(join(dir, "server", "app"), { recursive: true });
  writeFileSync(join(dir, "static", "chunks", "a.js"), js);
  try {
    const out = execFileSync("node", ["scripts/check-bundle.mjs"], { env: { PATH: process.env.PATH ?? "", NEXT_DIST_DIR: dir, ...env } as unknown as NodeJS.ProcessEnv, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { code: 0, out };
  } catch (e) {
    const x = e as { status: number; stderr: string };
    return { code: x.status, out: x.stderr };
  }
}

describe("npm run check:bundle", () => {
  it("きれいなビルドは OK", () => {
    expect(run('console.log("Data by CoinGecko API")').code).toBe(0);
  });
  it("CG- のキーの形・変数名があれば NG（値は表示しない）", () => {
    const r = run('var k="CG-ABCDEFGHIJKL1234";');
    expect(r.code).toBe(1);
    expect(r.out).not.toContain("ABCDEFGHIJKL1234");
    expect(run("process.env.COINGECKO_API_KEY").code).toBe(1);
    expect(run("process.env.SOLANA_RPC_URL").code).toBe(1);
  });
  it("環境変数の値（RPC の URL の一部を含む）があれば NG", () => {
    const env = { SOLANA_RPC_URL: "https://rpc.example.com/v2/SECRETPATHKEY123" };
    const r = run('fetch("https://rpc.example.com/v2/SECRETPATHKEY123")', env);
    expect(r.code).toBe(1);
    expect(r.out).not.toContain("SECRETPATHKEY123");
    expect(run('var x="SECRETPATHKEY123"', env).code).toBe(1);
  });
});
