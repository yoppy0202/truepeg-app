// 一覧（Board）の組み立て。
// キャッシュ: 銘柄の発見 6h、倍率（mint の読み取り）5 分、プール価格＋先物の「同時刻の組」120 秒。
import { redact } from "./limits";
import { callsToday, dailyLimit } from "./coingecko";
import { isUnreliable, judge } from "./band";
import { PriceHistory, compareAtRef, priceHistory, pullBackFactor } from "./history";
import { deviationBps, marketState, perShare, qualityFlags } from "./fairvalue";
import { WHY_UNAVAILABLE } from "./quoteNotes";
import { decideByQuote, failedFinal, lastCheck, scheduleChecks, type CheckTarget } from "./quoteCheck";
import { SnapshotStore, asOfLabel, fetchSnapshot, type Snapshot } from "./snapshot";
import { effectiveMultiplier, fetchMintInfos, type MintInfo } from "./solana";
import { classifyLiquidity, getPoolBalances, valueOnchain, verifyingPools, type TokenBalance } from "./onchain";
import { MIN_RESERVE_USD, loadUniverse } from "./universe";
import { isChecking, markLagging } from "./boardView";
import { ObsStore, obsStore, sustainOf, type Obs } from "./sustain";
import { episodesOf, sparkOf, statsOf, type Episode, type EpisodeStats } from "./episodes";
import { EPISODES_MAX, LAG_MIN_TOKENS } from "./params";
import { knownUnsupported, lastPoolQuote, poolQuoteFailedFinal, schedulePoolQuotes, type PoolQuoteOutcome, type PoolQuoteTarget } from "./poolQuote";
import { decideByPoolQuote, inlineNote, routedSideInBand } from "./poolQuoteVerdict";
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

/** 組を取るたびに、各銘柄のプール価格（1 株あたり）を履歴に足す（指示 27）。倍率が読めないとき・プールが使えないとき（残高 $10k 未満）は足さない */
export function recordHistory(entries: UniverseEntry[], snap: Snapshot, infos: Map<string, MintInfo | null>, hist: PriceHistory = priceHistory()): void {
  for (const e of entries) {
    const p = snap.pools[e.poolAddress];
    const m = infos.get(e.mint)?.multiplier ?? null;
    if (!p || p.price === null || (p.reserve !== null && p.reserve < MIN_RESERVE_USD) || !m) continue;
    const ps = perShare(p.price, m);
    if (ps !== null) hist.record(e.ticker, snap.asOf, ps, m.effective, e.poolAddress);
  }
}

/** 現在の対象銘柄の組。store は 1 つだけ作って使い回す。取るたびに、プール価格を履歴に足す */
export function snapshotStore(): SnapshotStore {
  return (g.__snapStore ??= new SnapshotStore(async (now, opts) => {
    const entries = g.__entries ?? [];
    const snap = await fetchSnapshot(entries, now, opts);
    try {
      recordHistory(entries, snap, await mintInfos(entries.map((e) => e.mint), snap.asOf));
    } catch {
      // 倍率が読めない（RPC の失敗）ときは点を足さない。次の組で足す。一覧は Warming up のまま
    }
    return snap;
  }));
}

/** outside band の行（約定が少ない行は判定が出ないので、ここに来るのは約定が足りている行）を、見積もりで確かめる。
 *  範囲外の行はすべて順番待ちの列に入れ（行数の上限なし）、背景で流動性の大きい順に 1 行ずつ確かめる（待たない）。
 *  確かめた結果（キャッシュ）があれば判定に反映する。前回の確かめがあれば、15 分を超えて取り直している間もそれを（経過時間つきで）使う。
 *  Not comparable（quote unavailable）にするのは、実際に試して取り直しでも取れなかった行・経路なしの行だけ。% は出さない */
export function applyQuoteChecks(rows: BoardRow[], infos: Map<string, MintInfo | null>, now: number, hist: PriceHistory = priceHistory()): void {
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
    const c0 = lastCheck(r.ticker, now);
    if (!c0 || !c0.fresh) {
      targets.push({ ticker: r.ticker, mint: r.mint, poolPrice: r.poolPrice as number, decimals: (infos.get(r.mint) as MintInfo).decimals, multiplier: r.multiplier as NonNullable<BoardRow["multiplier"]>, reserve: r.reserveUsd ?? 0 });
    }
    // 指示 27: 見積もり（いまの値）は、参照の時刻に引き戻して判定に使う。取った時刻のプール価格が履歴に無い見積もりは使わない（取り直しの結果を待つ）
    const c = c0 && pullRouted(c0, pullK(r, c0.ageSec, now, hist));
    // Pool quote（プールの状態から計算。Raydium CLMM だけ）。計算できた行は、この結果で判定する。まだ結果が無い行は pending（Checking quote…）
    if (onchainStep(r, c, infos, pqTargets, now, hist)) return;
    if (!c) {
      if (!c0 && failedFinal(r.ticker, now)) {
        r.quote = { state: "unconfirmed", sellPerShare: null, buyPerShare: null, midPerShare: null, midDeviationBps: null };
        unconfirmed();
      } else {
        r.quote = { state: "pending", sellPerShare: null, buyPerShare: null, midPerShare: null, midDeviationBps: null };
      }
      return;
    }
    const q = decideByQuote(r.bandBps as number, (r.reference as NonNullable<BoardRow["reference"]>).price, c.sell, c.buy);
    r.quote = q.state === "unconfirmed" ? q : { ...q, ageSec: c.ageSec, source: c.source, ...(c.raw ? { raw: c.raw } : {}) };
    if (q.state === "unconfirmed") {
      unconfirmed();
    } else if (q.state === "differ") {
      // プール（実際の約定）と見積もり（確約ではない）は別々の証拠。どちらにも丸めず、% はプールのまま持ち、見積もりの差は quote.midDeviationBps に持つ（一覧は両方を出す）
      r.verdict = "differ";
    } else if (q.state === "confirmed") {
      r.deviationBps = q.decidingBps as number; // Premium = Sell の差、Discount = Buy の差
    }
  });
  scheduleChecks(targets, now);
  schedulePoolQuotes(pqTargets, now);
}

/** 引き戻しの倍率 k（指示 27）。見積もりを取った時刻（now − ageSec）のプール価格に対する、参照の時刻のプール価格の比。
 *  参照と同じ時刻の比較を持たない行（tests の手組みの行など）は 1。履歴に取った時刻が無ければ null（使わない） */
function pullK(r: BoardRow, ageSec: number, now: number, hist: PriceHistory): number | null {
  if (r.poolAtRefPerShare == null) return 1;
  return pullBackFactor(hist, r.ticker, r.poolAtRefPerShare, Math.floor(now / 1000) - ageSec);
}

type Routed = NonNullable<ReturnType<typeof lastCheck>>;
/** 経路の見積もりを参照の時刻に引き戻す（Sell・Buy × k）。k が無ければ null（使わない）。元の値は raw に残す */
function pullRouted(c: Routed, k: number | null): (Routed & { raw?: { sellPerShare: number | null; buyPerShare: number | null } }) | null {
  if (k === null) return null;
  if (k === 1) return c;
  return { ...c, sell: c.sell === null ? null : c.sell * k, buy: c.buy === null ? null : c.buy * k, raw: { sellPerShare: c.sell, buyPerShare: c.buy } };
}

const view = (o: PoolQuoteOutcome, ageSec: number, ref: number, withDepth: boolean, k = 1): PoolQuoteView =>
  o.ok
    ? {
        state: "ok",
        sellPerShare: o.q.sellPerShare * k,
        buyPerShare: o.q.buyPerShare * k,
        midPerShare: o.q.midPerShare * k,
        midDeviationBps: ref > 0 ? ((o.q.midPerShare * k) / ref - 1) * 1e4 : null,
        ...(k !== 1 ? { raw: { sellPerShare: o.q.sellPerShare, buyPerShare: o.q.buyPerShare, midPerShare: o.q.midPerShare } } : {}),
        feeRate: o.q.feeRate,
        ticksCrossed: o.q.ticksCrossed,
        accountsRead: o.q.accountsRead,
        ageSec,
        ...(withDepth && o.q.depth ? { depth: o.q.depth, within1pct: o.q.within1pct } : !withDepth && o.q.within1pct ? { within1pct: o.q.within1pct } : {}),
      }
    : { state: "unavailable", sellPerShare: null, buyPerShare: null, midPerShare: null, midDeviationBps: null, kind: o.fail.kind, why: o.fail.why, ageSec };
/** 外から使う（詳細・Check a trade の行にも同じ形で付ける） */
export const poolQuoteView = view;

/** Pool quote で判定する。決めた行・結果待ち（pending）の行は true（呼び出し側は経路の見積もりの表に進まない）。計算できない行は false（指示 22 の表に進む）。
 *  経路の見積もり（c）は判定に使わず、r.quote に残して注記と詳細の表示だけに使う */
function onchainStep(r: BoardRow, c: ReturnType<typeof pullRouted> | undefined, infos: Map<string, MintInfo | null>, pqTargets: PoolQuoteTarget[], now: number, hist: PriceHistory): boolean {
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
  // 指示 27: Pool quote（いまの値）は参照の時刻に引き戻して使う。計算した時刻のプール価格が履歴に無いときは、取り直しの結果を待つ（pending）
  const k = pl.out.ok ? pullK(r, pl.ageSec, now, hist) : 1;
  if (k === null) {
    r.poolQuote = { state: "pending", sellPerShare: null, buyPerShare: null, midPerShare: null, midDeviationBps: null };
    r.quote = { state: "pending", sellPerShare: null, buyPerShare: null, midPerShare: null, midDeviationBps: null };
    return true;
  }
  r.poolQuote = view(pl.out, pl.ageSec, ref, false, k);
  if (!pl.out.ok) return false;
  const d = decideByPoolQuote(r.bandBps as number, ref, pl.out.q.sellPerShare * k, pl.out.q.buyPerShare * k);
  if (!d) return false;
  // 経路の見積もりは、注記と詳細の表示だけ（判定には使わない）
  r.quote = c ? { ...decideByQuote(r.bandBps as number, ref, c.sell, c.buy), ageSec: c.ageSec, source: c.source, ...(c.raw ? { raw: c.raw } : {}) } : { state: "pending", sellPerShare: null, buyPerShare: null, midPerShare: null, midDeviationBps: null };
  r.onchain = true;
  r.deviationBps = d.decidingBps;
  if (d.state === "inline") {
    r.verdict = "in band";
    r.onchainNote = inlineNote(d.sellDeviationBps, d.buyDeviationBps, r.bandBps as number);
  } else if (c && routedSideInBand(d.state, r.bandBps as number, ref, c.sell, c.buy)) {
    r.onchainNote = "routed-closer";
  }
  return true;
}

/** 観測を残し、範囲外の行が「続いているか」を判定する（指示 28）。Pool quote・経路の見積もりで決まったあとの最終の判定を記録する（確認中の行は記録しない）。
 *  範囲外の行に sustain を付ける: watching = 参照の時刻で 10 分未満（Premium / Discount とは言わない）、sustained = 10 分以上 */
export function applySustained(rows: BoardRow[], asOfSec: number, store: ObsStore = obsStore()): void {
  for (const r of rows) {
    if (isChecking(r)) continue;
    const ref = r.reference?.price ?? null;
    const bps = (v: number | null | undefined) => (ref && v ? (v / ref - 1) * 1e4 : null);
    const pq = r.poolQuote?.state === "ok" ? r.poolQuote : null;
    const out = r.verdict === "outside band" && r.deviationBps !== null;
    const state: Obs["state"] = r.verdict === "in band" ? "in" : out ? "out" : "na";
    store.record(r.ticker, {
      t: r.comparedAt ?? asOfSec - (r.refAgeSec ?? 0),
      state,
      dir: out ? ((r.deviationBps as number) > 0 ? 1 : -1) : 0,
      devBps: state === "na" ? null : r.deviationBps,
      bandBps: r.bandBps,
      refPrice: ref,
      poolAtRef: r.poolAtRefPerShare ?? null,
      sellBps: bps(pq?.sellPerShare),
      buyBps: bps(pq?.buyPerShare),
      why: state === "na" ? (r.verdict === "differ" ? "differ" : r.why) : null,
      pool: r.poolAddress,
    });
    if (out) r.sustain = sustainOf(store.list(r.ticker), store.startedAt);
  }
}

/** 行にスパークライン用の点（直近 2 時間・最大 24 点）を付け、全銘柄の区間（新しい順・最大 EPISODES_MAX 件）と統計を作る（指示 28 第 2 部）。記録からの計算だけ */
export function attachHistory(rows: BoardRow[], asOfSec: number, nowSec: number, store: ObsStore = obsStore()): { episodes: Episode[]; stats: EpisodeStats } {
  const all: Episode[] = [];
  let since: number | null = null;
  for (const r of rows) {
    const obs = store.list(r.ticker, r.poolAddress);
    if (obs.length === 0) continue;
    r.spark = sparkOf(obs, asOfSec);
    all.push(...episodesOf(r.ticker, obs));
    if (since === null || obs[0].t < since) since = obs[0].t;
  }
  all.sort((a, b) => b.startSec - a.startSec);
  return { episodes: all.slice(0, EPISODES_MAX), stats: statsOf(all, since, nowSec) };
}

/** 一覧の上の帯に出す「同じ時刻」: 比べられた行の参照の時刻の中央値と、それが組の時刻の何分前か。比べられた行が無ければ null */
export function comparedAtOf(rows: BoardRow[], asOfSec: number): { atSec: number; agoMin: number } | null {
  const xs = rows.filter((r) => typeof r.comparedAt === "number").map((r) => r.comparedAt as number).sort((a, b) => a - b);
  if (xs.length === 0) return null;
  const mid = xs.length % 2 ? xs[(xs.length - 1) / 2] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2;
  return { atSec: Math.round(mid), agoMin: Math.max(0, Math.round((asOfSec - mid) / 60)) };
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

  const hist = priceHistory();
  // 履歴が空のうちは点を足してから比べる（組を取ったときに足せなかった場合の保険。同じ時刻の点は足されない）
  recordHistory(uni.entries, snap, infos, hist);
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
    const nowDev = deviationBps(ps, ref);
    const flags = qualityFlags(reserve, p?.tradesH1 ?? null, p?.lastTrade ?? null);
    // 指示 27: 参照と同じ時刻（スナップショットの時刻 − 参照の古さ）のプール価格で比べる。履歴が足りなければ null（Warming up）
    const same = ps !== null && ref ? compareAtRef(hist, e.ticker, snap.asOf, ref.ageSec, ref.price) : null;
    const dev = same ? same.deviationBps : null;
    const j = judge({ deviationBps: nowDev, reference: ref, sameTime: same, thin: flags.thin, old: flags.old, empty: liq.state === "empty" });
    return {
      ticker: e.ticker,
      name: e.name,
      iconUrl: e.iconUrl,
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
      comparedAt: same ? same.atSec : null,
      poolAtRefPerShare: same ? same.poolAtRef : null,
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

  applyQuoteChecks(rows, infos, now, hist);
  applySustained(rows, snap.asOf);
  const hx = attachHistory(rows, snap.asOf, nowSec);
  const lag = markLagging(rows, LAG_MIN_TOKENS);
  const at = comparedAtOf(rows, snap.asOf);

  return {
    ...(lag ? { lag } : {}),
    ...(at ? { comparedAt: at } : {}),
    episodes: hx.episodes,
    episodeStats: hx.stats,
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
