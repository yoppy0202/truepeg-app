// 一覧の配置の規則（指示 31 第 1 部）。画面から切り離した純関数。判定・しきい値には触れない（labelOf・sustain・episodeStats の値を読むだけ）。
import { WHY_WARMING } from "./band";
import { labelOf } from "./boardView";
import type { Episode, EpisodeStats } from "./episodes";
import type { Board, BoardRow } from "./types";

/** 絞り込み。comparable = 比較できる（In line・Watching・Premium・Discount・Differ。既定）。範囲内 = In line */
export type FilterId = "comparable" | "Premium" | "Discount" | "Watching" | "In line" | "Differ";

/** ヘッダーの「N 秒前に更新」。60 秒を超えたら点を --muted にする（stale） */
export const FRESH_SEC = 60;
export function freshness(nowMs: number, loadedMs: number): { sec: number; stale: boolean } {
  const sec = Math.max(0, Math.floor((nowMs - loadedMs) / 1000));
  return { sec, stale: sec > FRESH_SEC };
}

export const isComparable = (r: BoardRow): boolean => labelOf(r) !== "Not comparable";

/** ピルの件数。「確認中」（見積もり待ち）の行は、これまでどおり In line・Premium・Discount には数えない */
export function filterCounts(rows: BoardRow[]): Record<FilterId, number> & { notComparable: number } {
  const c = { comparable: 0, Premium: 0, Discount: 0, Watching: 0, "In line": 0, Differ: 0, notComparable: 0 };
  for (const r of rows) {
    const l = labelOf(r);
    if (l === "Not comparable") c.notComparable++;
    else {
      c.comparable++;
      c[l]++;
    }
  }
  return c;
}

/** 検索の一致（ティッカーか社名）。空なら全部 */
export function matchesQuery(r: BoardRow, q: string): boolean {
  const needle = q.trim().toLowerCase();
  return !needle || r.ticker.toLowerCase().includes(needle) || (r.name ?? "").toLowerCase().includes(needle);
}

export const matchesFilter = (r: BoardRow, f: FilterId): boolean => (f === "comparable" ? isComparable(r) : labelOf(r) === f);

// ---- 冒頭のパネル「いま続いている乖離」 ----

export type LastingItem = { ticker: string; dir: 1 | -1; durationSec: number; sinceSec: number | null; endSec: number | null; gapBps: number | null };
export type Lasting =
  | { kind: "now"; top: LastingItem; more: number }
  | { kind: "past"; top: LastingItem }
  | { kind: "none" };

/** 続いている Premium / Discount（いちばん長いものを 1 件、ほかは件数）。無ければ直近 24 時間（記録の範囲）でいちばん長かった区間。それも無ければ none */
export function lastingOf(rows: BoardRow[], episodes: readonly Episode[] | undefined): Lasting {
  const now = rows
    .filter((r) => {
      const l = labelOf(r);
      return (l === "Premium" || l === "Discount") && r.sustain?.state === "sustained";
    })
    .map((r): LastingItem => ({ ticker: r.ticker, dir: labelOf(r) === "Premium" ? 1 : -1, durationSec: r.sustain?.durationSec ?? 0, sinceSec: r.sustain?.sinceSec ?? null, endSec: null, gapBps: r.deviationBps }))
    .sort((a, b) => b.durationSec - a.durationSec);
  if (now.length > 0) return { kind: "now", top: now[0], more: now.length - 1 };
  const done = (episodes ?? []).filter((e) => e.sustained && !e.ongoing).sort((a, b) => b.durationSec - a.durationSec);
  if (done.length > 0) {
    const e = done[0];
    return { kind: "past", top: { ticker: e.ticker, dir: e.dir, durationSec: e.durationSec, sinceSec: e.startSec, endSec: e.endSec, gapBps: e.maxDevBps } };
  }
  return { kind: "none" };
}

/** 冒頭の下段の 3 つの数字。区間の数と中央値は episodeStats のまま（中央値は 3 件未満なら null） */
export function topNumbers(board: Board): { inLine: number; watching: number; episodes: number | null; medianSec: number | null } {
  const c = filterCounts(board.rows);
  const s: EpisodeStats | undefined = board.episodeStats;
  const has = !!s && s.sinceSec !== null;
  return { inLine: c["In line"], watching: c.Watching, episodes: has ? s.count : null, medianSec: has ? s.medianSec : null };
}

// ---- 表の列 ----

/** 売ると・買うと（参照との差、bps）。Pool quote（無ければ経路の見積もり）が無い行は single だけ（1 つの値を中央に） */
export type Legs = { sell: number | null; buy: number | null; single: number | null };
export function legsOf(r: BoardRow): Legs {
  const ref = r.reference?.price ?? null;
  const dev = (v: number | null | undefined) => (v && ref ? (v / ref - 1) * 1e4 : null);
  if (isComparable(r) && ref) {
    if (r.poolQuote?.state === "ok") {
      const sell = dev(r.poolQuote.sellPerShare);
      const buy = dev(r.poolQuote.buyPerShare);
      if (sell !== null && buy !== null) return { sell, buy, single: null };
    }
    const q = r.quote;
    if (q && (q.state === "confirmed" || q.state === "differ")) {
      const sell = dev(q.sellPerShare);
      const buy = dev(q.buyPerShare);
      if (sell !== null && buy !== null) return { sell, buy, single: null };
    }
  }
  return { sell: null, buy: null, single: isComparable(r) ? (r.poolDeviationBps ?? r.deviationBps) : null };
}

/** ±1% の深さ。Pool quote の深さがあればその額、無ければ表示の流動性（reported = true で --muted と「(reported)」） */
export type Depth = { usd: number | null; atLeast: boolean; reported: boolean };
export function depthOf(r: BoardRow): Depth {
  const w = r.poolQuote?.state === "ok" ? r.poolQuote.within1pct : undefined;
  if (w) return { usd: w.usd, atLeast: w.atLeast, reported: false };
  return { usd: r.reserveUsd, atLeast: false, reported: true };
}

/** 行の注記（チップの横に出す短い 1 つ）: 続いている時間（分）か、手数料（Pool quote の手数料が 0.5% 以上のとき）。それ以外は無し */
export const FEE_NOTE_MIN = 0.005;
export function feeNote(r: BoardRow): number | null {
  const f = r.poolQuote?.state === "ok" ? r.poolQuote.feeRate : undefined;
  return f != null && f >= FEE_NOTE_MIN ? f : null;
}

// ---- 並び ----

export type SortKey = "default" | "sell" | "buy" | "depth" | "price";
export type SortState = { key: SortKey; dir: "asc" | "desc" };
export const DEFAULT_SORT: SortState = { key: "default", dir: "desc" };

const rank = (r: BoardRow): number => {
  const l = labelOf(r);
  return l === "Premium" || l === "Discount" ? 0 : l === "Watching" ? 1 : 2;
};

/** 既定の並び: 続いている乖離（長い順）→ 観察中 → それ以外を流動性の大きい順。同じなら元の順序 */
function byDefault(a: BoardRow, b: BoardRow): number {
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (ra === 0) return (b.sustain?.durationSec ?? 0) - (a.sustain?.durationSec ?? 0);
  return (b.reserveUsd ?? -1) - (a.reserveUsd ?? -1);
}

const value = (r: BoardRow, k: Exclude<SortKey, "default">): number | null => {
  if (k === "price") return r.perShare;
  if (k === "depth") return depthOf(r).usd;
  const l = legsOf(r);
  return (k === "sell" ? l.sell : l.buy) ?? l.single;
};

/** 並べ替え。値が無い行は、向きにかかわらず末尾 */
export function sortRows(rows: BoardRow[], s: SortState): BoardRow[] {
  const idx = new Map(rows.map((r, i) => [r, i]));
  const out = [...rows];
  if (s.key === "default") return out.sort((a, b) => byDefault(a, b) || (idx.get(a) as number) - (idx.get(b) as number));
  const k = s.key;
  const sign = s.dir === "asc" ? 1 : -1;
  return out.sort((a, b) => {
    const va = value(a, k);
    const vb = value(b, k);
    if (va === null && vb === null) return (idx.get(a) as number) - (idx.get(b) as number);
    if (va === null) return 1;
    if (vb === null) return -1;
    return (va - vb) * sign || (idx.get(a) as number) - (idx.get(b) as number);
  });
}

/** 見出しのクリックで次の状態へ: 別の列 → 降順、同じ列の降順 → 昇順、昇順 → 既定に戻る */
export function nextSort(cur: SortState, key: Exclude<SortKey, "default">): SortState {
  if (cur.key !== key) return { key, dir: "desc" };
  return cur.dir === "desc" ? { key, dir: "asc" } : DEFAULT_SORT;
}

export const ariaSort = (cur: SortState, key: SortKey): "ascending" | "descending" | "none" => (cur.key !== key || key === "default" ? "none" : cur.dir === "asc" ? "ascending" : "descending");

// ---- 比較できない銘柄の理由の内訳 ----

export type ReasonId = "thin" | "fewTrades" | "empty" | "noRef" | "warming" | "other";
/** 判定の理由（lib/band.ts の why）を、画面の 5 つの区分に分ける。文言の元は why のまま（新しい判定はしない） */
export function reasonOf(r: BoardRow): ReasonId {
  const why = r.why ?? "";
  if (r.liquidityState === "empty" || why.startsWith("empty pool")) return "empty";
  if (why.startsWith("thin pool") || r.thinPool) return "thin";
  if (why.startsWith("few recent trades")) return "fewTrades";
  if (why === "no reference" || why === "no pool price" || why === "reference temporarily unavailable") return "noRef";
  if (why === WHY_WARMING) return "warming";
  return "other";
}

export function reasonCounts(rows: BoardRow[]): { id: ReasonId; n: number }[] {
  const order: ReasonId[] = ["thin", "fewTrades", "empty", "noRef", "warming", "other"];
  const m = new Map<ReasonId, number>();
  for (const r of rows) m.set(reasonOf(r), (m.get(reasonOf(r)) ?? 0) + 1);
  return order.filter((id) => m.has(id)).map((id) => ({ id, n: m.get(id) as number }));
}
