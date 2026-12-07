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

/** Jupiter の swapInfo.label → CoinGecko の dex id の対応表（指示 26）。実際の応答（2026-12-07、36 銘柄の詳細）に出たラベルのうち、対応が言えるものだけ。
 *  値の null は「CoinGecko のプール一覧に出ない、会社が自前で動かす AMM（prop AMM）」で、一覧のどのプールとも一致しない。
 *  この表に無いラベル（Riptide・Denali・Scorch など）は「対応が分からない」ので、経路についての文は出さない */
export const LABEL_DEX: Record<string, string | null> = {
  [norm("Whirlpool")]: "orca",
  [norm("Raydium CLMM")]: "raydium-clmm",
  [norm("Raydium")]: "raydium",
  [norm("Meteora DLMM")]: "meteora",
  [norm("Meteora DAMM v2")]: "meteora-damm-v2",
  [norm("Byreal")]: "byreal",
  [norm("Hadron")]: "hadron",
  [norm("Manifest")]: "manifest",
  [norm("PancakeSwap")]: "pancakeswap-v3-solana",
  [norm("HumidiFi")]: null,
  [norm("ZeroFi")]: null,
  [norm("GoonFi V2")]: null,
  [norm("BisonFi")]: null,
  [norm("SolFi V2")]: null,
};

/** 見積もりの経路に、一覧のプール（dexes = 一覧にある DEX の id）と同じ DEX が 1 つでもあるか。
 *  あれば true。無くて、経路のラベルがすべて対応表にあるときだけ false（「一覧のプールを通りません」と言ってよい）。ラベルが無い・対応が分からないラベルがあるときは null（言えない） */
export function routesThrough(dexes: (string | null | undefined)[], s: QuoteSource | undefined | null): boolean | null {
  if (!s || s.labels.length === 0) return null;
  const listed = new Set(dexes.filter((d): d is string => !!d));
  let unknown = false;
  for (const l of s.labels) {
    const k = norm(l);
    if (!(k in LABEL_DEX)) unknown = true;
    else if (LABEL_DEX[k] && listed.has(LABEL_DEX[k] as string)) return true;
  }
  return unknown ? null : false;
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
