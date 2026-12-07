// 一覧（Board）の組み立て。
// キャッシュ: 銘柄の発見 6h、倍率（mint の読み取り）5 分、プール価格＋先物の「同時刻の組」120 秒。
import { redact } from "./limits";
import { callsToday, dailyLimit } from "./coingecko";
import { isUnreliable, judge } from "./band";
import { deviationBps, marketState, perShare, qualityFlags } from "./fairvalue";
import { WHY_UNAVAILABLE } from "./quoteNotes";
import { decideByQuote, failedFinal, lastCheck, scheduleChecks, type CheckTarget } from "./quoteCheck";
import { SnapshotStore, asOfLabel, fetchSnapshot } from "./snapshot";
import { effectiveMultiplier, fetchMintInfos, type MintInfo } from "./solana";
import { classifyLiquidity, getPoolBalances, valueOnchain, verifyingPools, type TokenBalance } from "./onchain";
import { MIN_RESERVE_USD, loadUniverse } from "./universe";
import { markLagging } from "./boardView";
import { LAG_MIN_TOKENS } from "./params";
import { knownUnsupported, lastPoolQuote, poolQuoteFailedFinal, schedulePoolQuotes, type PoolQuoteOutcome, type PoolQuoteTarget } from "./poolQuote";
import { decideByPoolQuote, routedInBand } from "./poolQuoteVerdict";
import type { Board, BoardRow, PoolQuoteView, UniverseEntry } from "./types";

const MINT_TTL = 5 * 60_000;

const g = globalThis as unknown as {
  __mint?: { at: number; map: Map<string, MintInfo | null> };
  __snapStore?: SnapshotStore;
  __entries?: UniverseEntry[];
};

/** mint の情報（桁数・倍率）。有効な倍率は取り出すたびに時刻から計算し直す */
export async function mintInfos(mints: string[], nowSec = Math.floor(Date.now() / 1000)): Promise<Map<string, MintInfo | null>> {
  const c = g.__mint;
  if (c && Date.now() - c.at < MINT_TTL && mints.every((m) => c.map.has(m))) {
    return new Map(
      [...c.map].map(([k, v]) => [
        k,
        v && {
          ...v,
          multiplier: v.multiplier && effectiveMultiplier(v.multiplier.stored, v.multiplier.next, v.multiplier.effectiveAt, nowSec),
        },
      ]),
    );
  }
  const map = await fetchMintInfos(mints, nowSec);
  g.__mint = { at: Date.now(), map };
  return map;
}

/** 現在の対象銘柄の組。store は 1 つだけ作って使い回す */
export function snapshotStore(): SnapshotStore {
  return (g.__snapStore ??= new SnapshotStore((now, opts) => fetchSnapshot(g.__entries ?? [], now, opts)));
}

/** outside band の行（約定が少ない行は判定が出ないので、ここに来るのは約定が足りている行）を、見積もりで確かめる。
 *  範囲外の行はすべて順番待ちの列に入れ（行数の上限なし）、背景で流動性の大きい順に 1 行ずつ確かめる（待たない）。
 *  確かめた結果（キャッシュ）があれば判定に反映する。前回の確かめがあれば、15 分を超えて取り直している間もそれを（経過時間つきで）使う。
 *  Not comparable（quote unavailable）にするのは、実際に試して取り直しでも取れなかった行・経路なしの行だけ。% は出さない */
export function applyQuoteChecks(rows: BoardRow[], infos: Map<string, MintInfo | null>, now: number): void {
  const outside = rows.filter((r) => r.verdict === "outside band" && r.reference && r.bandBps !== null && r.deviationBps !== null && r.poolPrice !== null && r.multiplier && infos.get(r.mint));
  outside.sort((a, b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0));
  const targets: CheckTarget[] = [];
  const pqTargets: PoolQuoteTarget[] = [];
  outside.forEach((r) => {
    const poolDev = r.deviationBps as number;
    r.poolDeviationBps = poolDev;
    const unconfirmed = () => {
      r.verdict = "not comparable";
      r.why = WHY_UNAVAILABLE;
    };
    // 前回の確かめがあれば、取り直している間（15 分を超えても）それを出し続ける。
    // 前回の結果が無い行は、順番が来ていない・確認中・取り直しの待ちのあいだ pending（Checking quote…）。実際に試して取り直しでも取れなかった行だけ Not comparable
    const c = lastCheck(r.ticker, now);
    if (!c || !c.fresh) {
      targets.push({ ticker: r.ticker, mint: r.mint, poolPrice: r.poolPrice as number, decimals: (infos.get(r.mint) as MintInfo).decimals, multiplier: r.multiplier as NonNullable<BoardRow["multiplier"]>, reserve: r.reserveUsd ?? 0 });
    }
    // Pool quote（プールの状態から計算。Raydium CLMM だけ）。計算できた行は、この結果で判定する。まだ結果が無い行は pending（Checking quote…）
    if (onchainStep(r, poolDev, c, infos, pqTargets, now)) return;
    if (!c) {
      if (failedFinal(r.ticker, now)) {
        r.quote = { state: "unconfirmed", sellPerShare: null, buyPerShare: null, midPerShare: null, midDeviationBps: null };
        unconfirmed();
      } else {
        r.quote = { state: "pending", sellPerShare: null, buyPerShare: null, midPerShare: null, midDeviationBps: null };
      }
      return;
    }
    const q = decideByQuote(poolDev, r.bandBps as number, (r.reference as NonNullable<BoardRow["reference"]>).price, c.sell, c.buy);
    r.quote = q.state === "unconfirmed" ? q : { ...q, ageSec: c.ageSec, source: c.source };
    if (q.state === "unconfirmed") {
      unconfirmed();
    } else if (q.state === "differ") {
      // プール（実際の約定）と見積もり（確約ではない）は別々の証拠。どちらにも丸めず、% はプールのまま持ち、見積もりの差は quote.midDeviationBps に持つ（一覧は両方を出す）
      r.verdict = "differ";
    } else if (q.state === "confirmed") {
      r.deviationBps = q.midDeviationBps;
    }
  });
  scheduleChecks(targets, now);
  schedulePoolQuotes(pqTargets, now);
}

const view = (o: PoolQuoteOutcome, ageSec: number, ref: number, withDepth: boolean): PoolQuoteView =>
  o.ok
    ? {
        state: "ok",
        sellPerShare: o.q.sellPerShare,
        buyPerShare: o.q.buyPerShare,
        midPerShare: o.q.midPerShare,
        midDeviationBps: ref > 0 ? (o.q.midPerShare / ref - 1) * 1e4 : null,
        feeRate: o.q.feeRate,
        ticksCrossed: o.q.ticksCrossed,
        accountsRead: o.q.accountsRead,
        ageSec,
        ...(withDepth && o.q.depth ? { depth: o.q.depth, within1pct: o.q.within1pct } : {}),
      }
    : { state: "unavailable", sellPerShare: null, buyPerShare: null, midPerShare: null, midDeviationBps: null, kind: o.fail.kind, why: o.fail.why, ageSec };
/** 外から使う（詳細・Check a trade の行にも同じ形で付ける） */
export const poolQuoteView = view;

/** Pool quote で判定する。決めた行・結果待ち（pending）の行は true（呼び出し側は経路の見積もりの表に進まない）。計算できない行は false（指示 22 の表に進む）。
 *  経路の見積もり（c）は判定に使わず、r.quote に残して注記と詳細の表示だけに使う */
function onchainStep(r: BoardRow, poolDev: number, c: ReturnType<typeof lastCheck>, infos: Map<string, MintInfo | null>, pqTargets: PoolQuoteTarget[], now: number): boolean {
  const ref = (r.reference as NonNullable<BoardRow["reference"]>).price;
  const unsupported = knownUnsupported(r.poolAddress, now);
  const pl = lastPoolQuote(r.poolAddress, now);
  if (!unsupported && (!pl || !pl.fresh)) {
    pqTargets.push({ ticker: r.ticker, pool: r.poolAddress, mint: r.mint, poolPrice: r.poolPrice as number, decimals: (infos.get(r.mint) as MintInfo).decimals, multiplier: r.multiplier as NonNullable<BoardRow["multiplier"]>, reserve: r.reserveUsd ?? 0 });
  }
  if (unsupported) {
    r.poolQuote = { state: "unavailable", sellPerShare: null, buyPerShare: null, midPerShare: null, midDeviationBps: null, kind: unsupported.kind, why: unsupported.why };
    return false;
  }
  if (!pl) {
    if (poolQuoteFailedFinal(r.poolAddress, now)) {
      r.poolQuote = { state: "unavailable", sellPerShare: null, buyPerShare: null, midPerShare: null, midDeviationBps: null, kind: "failed", why: "could not be computed" };
      return false;
    }
    r.poolQuote = { state: "pending", sellPerShare: null, buyPerShare: null, midPerShare: null, midDeviationBps: null };
    r.quote = { state: "pending", sellPerShare: null, buyPerShare: null, midPerShare: null, midDeviationBps: null };
    return true;
  }
  r.poolQuote = view(pl.out, pl.ageSec, ref, false);
  if (!pl.out.ok) return false;
  const d = decideByPoolQuote(poolDev, r.bandBps as number, ref, pl.out.q.sellPerShare, pl.out.q.buyPerShare);
  if (!d) return false;
  // 経路の見積もりは、注記と詳細の表示だけ（判定には使わない）
  r.quote = c ? { ...decideByQuote(poolDev, r.bandBps as number, ref, c.sell, c.buy), ageSec: c.ageSec, source: c.source } : { state: "pending", sellPerShare: null, buyPerShare: null, midPerShare: null, midDeviationBps: null };
  r.onchain = true;
  r.deviationBps = d.midDeviationBps;
  if (d.state === "differ") {
    r.verdict = "differ";
  } else if (d.state === "inline") {
    r.verdict = "in band";
    r.onchainNote = "printed-away";
  } else if (c && routedInBand(r.bandBps as number, ref, c.sell, c.buy)) {
    r.onchainNote = "routed-closer";
  }
  return true;
}

export async function buildBoard(now = Date.now()): Promise<Board> {
  const warnings: string[] = [];
  const nowSec = Math.floor(now / 1000);
  const uni = await loadUniverse();
  g.__entries = uni.entries;

  const { snap, fresh, reason } = await snapshotStore().get(now);
  const refsState = snap.refsState ?? "ok";
  if (refsState === "unavailable") warnings.push("Reference prices are temporarily unavailable. Pool data is shown without a verdict.");
  if (refsState === "partial") warnings.push("Reference prices are incomplete right now. Tokens without enough futures markets show Not comparable.");
  if (!fresh) warnings.push(`${reason}; showing the last snapshot ${asOfLabel(snap.asOf)}`);

  let infos = new Map<string, MintInfo | null>();
  try {
    infos = await mintInfos(uni.entries.map((e) => e.mint), nowSec);
  } catch (e) {
    warnings.push(`Solana RPC is unreachable (${redact((e as Error).message)}): multipliers are unavailable, so per-share prices and verdicts cannot be shown`);
  }

  // チェーン上の残高（10 分キャッシュ）。待たない: 読み取り中のプールは verifying（表示値のまま）で一覧を先に出し、読み終えたら次の更新で onchain に変わる。
  // RPC が落ちていても一覧は出す（unverified = 表示値のまま）
  let balances = new Map<string, TokenBalance[] | null>();
  let verifying = new Set<string>();
  const poolAddrs = uni.entries.map((e) => e.poolAddress);
  try {
    balances = await getPoolBalances(poolAddrs, now, 0);
    verifying = verifyingPools(poolAddrs);
  } catch (e) {
    warnings.push(`Solana RPC is unreachable (${redact((e as Error).message)}): liquidity is shown as displayed and marked unverified`);
  }

  const rows: BoardRow[] = uni.entries.map((e) => {
    const p = snap.pools[e.poolAddress];
    const cgReserve = p?.reserve ?? null;
    const bal = balances.get(e.poolAddress) ?? null;
    const onchain = bal ? valueOnchain(bal, e.mint, p?.price ?? null) : null;
    const liq = classifyLiquidity(cgReserve, onchain ? onchain.usd : null, verifying.has(e.poolAddress));
    const reserve = liq.usd;
    const unused = cgReserve !== null && cgReserve < MIN_RESERVE_USD;
    const poolPrice = unused ? null : (p?.price ?? null);
    const m = infos.get(e.mint)?.multiplier ?? null;
    const ref = snap.refs[e.rwaId] ?? null;
    const ps = perShare(poolPrice, m);
    const dev = deviationBps(ps, ref);
    const flags = qualityFlags(reserve, p?.tradesH1 ?? null, p?.lastTrade ?? null);
    const j = judge({ deviationBps: dev, reference: ref, changes: p?.changes ?? null, lastTrade: p?.lastTrade ?? null, thin: flags.thin, old: flags.old, empty: liq.state === "empty" });
    return {
      ticker: e.ticker,
      name: e.name,
      mint: e.mint,
      poolAddress: e.poolAddress,
      poolName: e.poolName,
      poolPrice,
      reserveUsd: reserve,
      cgReserveUsd: cgReserve,
      liquidityState: liq.state,
      multiplier: m,
      perShare: ps,
      reference: ref,
      deviationBps: dev,
      rawDeviationBps: deviationBps(poolPrice, ref),
      verdict: j.verdict,
      why: refsState === "unavailable" ? "reference temporarily unavailable" : j.why,
      bandBps: j.bandBps,
      exchangeBps: j.exchangeBps,
      timeBps: j.timeBps,
      refAgeSec: ref ? ref.ageSec : null,
      poolLastTrade: p?.lastTrade ?? null,
      unreliable: isUnreliable(ps, ref ? ref.price : null),
      secondsToChange: m?.pending ? m.effectiveAt - nowSec : null,
      thinPool: unused,
      thin: flags.thin,
      old: flags.old,
      tradesH1: p?.tradesH1 ?? null,
    };
  });

  applyQuoteChecks(rows, infos, now);
  const lag = markLagging(rows, LAG_MIN_TOKENS);

  return {
    ...(lag ? { lag } : {}),
    asOf: snap.asOf,
    marketState: marketState(now),
    rows,
    notListed: uni.skipped,
    ledgerCount: uni.ledger.length,
    stale: !fresh,
    refUnavailable: refsState === "unavailable",
    warnings,
    cgCalls: { today: callsToday(), limit: dailyLimit() },
  };
}
