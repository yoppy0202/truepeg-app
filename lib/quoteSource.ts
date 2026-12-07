// 見積もりの出どころの表示と、詳細ページの 2 つの事実の文（どちらも今ある値から数えるだけ。新しい呼び出しはしない）。
import { MIN_RESERVE_USD, MIN_TRADES_H1 } from "./params";
import type { QuoteSource } from "./types";

/** 「via Raydium CLMM, Riptide」の中身。ラベルが無ければ router 名（RFQ を除く指定なので通常は metis）。何も無ければ null */
export function viaText(s: QuoteSource | undefined | null): string | null {
  if (!s) return null;
  const labels = s.labels.length > 0 ? s.labels : s.routers;
  return labels.length > 0 ? labels.join(", ") : null;
}

const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
/** CoinGecko の dex id と Jupiter の swapInfo.label の呼び名の違い（Orca = Whirlpool） */
const ALIAS: Record<string, string[]> = { orca: ["whirlpool"], meteora: ["meteoradlmm", "meteoradamm", "meteora"], raydium: ["raydium"] };

/** 見積もりの経路に、一覧のプールと同じ DEX が 1 つでもあるか。dex が分からない・経路のラベルが無いときは null（言えない） */
export function routesThrough(dex: string | null | undefined, s: QuoteSource | undefined | null): boolean | null {
  if (!dex || !s || s.labels.length === 0) return null;
  const d = norm(dex);
  const keys = [d, ...(ALIAS[d] ?? []), ...(ALIAS[d.replace(/(clmm|cpmm|amm|dlmm|v2)$/, "")] ?? [])];
  return s.labels.some((l) => keys.some((k) => norm(l).includes(k) || k.includes(norm(l))));
}

type P = { counted: boolean; perShare: number | null; tradesH1: number | null; reserve: number | null };
/** 約定の条件を通るプール（残高 $10k 以上・直近 1 時間に 5 件以上）のうち、一覧のプールと同じ側に範囲外のものの数。比べられるプールが 2 つ未満なら null */
export function sameSideCount(pools: P[], refPrice: number, bandBps: number, mainDevBps: number): { n: number; m: number } | null {
  const active = pools.filter((p) => p.counted && p.perShare !== null && (p.reserve ?? 0) >= MIN_RESERVE_USD && (p.tradesH1 ?? 0) >= MIN_TRADES_H1);
  if (active.length < 2) return null;
  const n = active.filter((p) => {
    const dev = ((p.perShare as number) / refPrice - 1) * 1e4;
    return Math.abs(dev) > bandBps && Math.sign(dev) === Math.sign(mainDevBps);
  }).length;
  return { n, m: active.length };
}
