// 指示 28（Byreal）: 検証用の固定データ（tests/fixtures/byreal_pools.json。scripts/capture_clmm_fixtures.mjs <board.json> --byreal <ティッカー:プール> で取る。読み取りだけ）の事実を残す。
// 結果: プログラム ID を切り替えるだけでは足りない（tick 配列の形が Raydium と違う）ので、Pool quote は Byreal に対応していない（lib/poolQuote.ts は従来どおり unsupported-dex）。
// このテストは「何が同じで、何が違うか」の記録で、対応するときの出発点。対応できたら、±1bps の一致のテストをここに足す
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CLMM_PROGRAM, bitmapExtensionAddress, tickArrayAddress } from "@/lib/clmm";
import { sha256, type RawFixture } from "./clmmFixture";

const BYREAL_PROGRAM = "REALQqNEomY6cQGZJUGwywTBD2UmDT32rZcNnfxQ5N2";
const fx = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "byreal_pools.json"), "utf8")) as RawFixture & { program: string };
const p = fx.pools[0];
const size = (a: { account: { data: string } | null }) => Buffer.from(a.account!.data, "base64").length;

describe("Byreal の固定データ（HOODx のプール。Jupiter は Byreal だけ）", () => {
  it("プールの口座は Byreal のプログラム所有。Jupiter の経路は Byreal だけ", () => {
    expect(fx.program).toBe(BYREAL_PROGRAM);
    expect(p.poolAccount!.owner).toBe(BYREAL_PROGRAM);
    for (const d of ["sell", "buy"] as const) expect(p.jupiter[d].labels).toEqual(["Byreal"]);
  });
  it("アドレス: tick 配列・ビットマップ拡張のアドレスは、Raydium のプログラム ID の導出では一致しない（導出にプログラム ID を使う。Byreal の ID での一致は、実装時に別の版で確認済み: tick 配列 17 本中 16 本・拡張 1 本）", () => {
    expect(bitmapExtensionAddress(p.pool, sha256)).not.toBe(p.bitmapExtension.address);
    const arrays = p.tickArrays.filter((a) => a.account);
    expect(arrays.length).toBeGreaterThan(0);
    for (const a of arrays) expect(tickArrayAddress(p.pool, a.start, sha256)).not.toBe(a.address);
    expect(CLMM_PROGRAM).not.toBe(BYREAL_PROGRAM);
  });
  it("違う: tick 配列の大きさが一定ではない（Raydium は 10,240 バイト固定）ので、lib/clmm.ts の parseTickArray では読めない", () => {
    const sizes = new Set(p.tickArrays.filter((a) => a.account).map(size));
    expect(sizes.size).toBeGreaterThan(1);
    expect(sizes.has(10240)).toBe(true);
  });
});
