// tests/fixtures/clmm_pools.json（scripts/capture_clmm_fixtures.mjs で取った 5 プールの生データ）を、lib/clmm.ts の入力に直す。
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { b58encode, parseAmmConfig, parseBitmapExtension, parsePool, parseTickArray, type BitmapExtension, type PoolParsed, type TickArray } from "../lib/clmm";

export const sha256 = (b: Uint8Array) => new Uint8Array(createHash("sha256").update(b).digest());
const b64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));

type Acc = { owner: string; data: string } | null;
export type RawFixture = {
  capturedAt: string;
  pools: {
    ticker: string;
    pool: string;
    mint: string;
    multiplier: number;
    slot: number;
    poolPriceUsed: number;
    stockIsToken0: boolean;
    config: { address: string; data: string | null };
    poolAccount: Acc;
    mints: Record<string, string | null>;
    bitmapExtension: { address: string; account: Acc };
    tickArrays: { start: number; address: string; account: Acc }[];
    sellRaw: number;
    buyRaw: number;
    jupiter: Record<"sell" | "buy", { status: number; outAmount: string | null; inAmount: string | null; feeBps: number | null; feeMint: string | null; labels: string[]; percents: number[] }>;
  }[];
};
export const rawFixture = (): RawFixture => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "clmm_pools.json"), "utf8")) as RawFixture;

export type Loaded = {
  raw: RawFixture["pools"][number];
  pool: PoolParsed;
  feeRate: number;
  ext: BitmapExtension | null;
  arrays: Map<number, TickArray | null>;
};
export function load(p: RawFixture["pools"][number]): Loaded {
  const pool = parsePool(b64(p.poolAccount!.data), b58encode);
  const cfg = parseAmmConfig(b64(p.config.data!));
  const ext = p.bitmapExtension.account ? parseBitmapExtension(b64(p.bitmapExtension.account.data), b58encode) : null;
  const arrays = new Map<number, TickArray | null>();
  for (const a of p.tickArrays) arrays.set(a.start, a.account ? parseTickArray(b64(a.account.data), pool.tickSpacing, b58encode) : null);
  return { raw: p, pool, feeRate: cfg.tradeFeeRate, ext, arrays };
}
