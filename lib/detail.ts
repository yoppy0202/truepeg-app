// 銘柄の詳細: プール一覧と価格差、参照の内訳、倍率、売り見積もり。
import { cgGet } from "./coingecko";
import { judge, type Judgement } from "./band";
import { perShare, qualityFlags } from "./fairvalue";
import { mergeSources, quoteBuyRaw, quoteSellRaw, sellAmountRaw, summarizeBuy, summarizeQuote, type QuoteResult, type SellQuote } from "./jupiter";
import { routesThrough, sameSideCount } from "./quoteSource";
import { mintInfos, poolQuoteView, recordHistory, snapshotStore } from "./board";
import { compareAtRef, priceHistory } from "./history";
import { obsStore, sustainWith, type Sustain } from "./sustain";
import { historyOf, type TokenHistory } from "./episodes";
import { getPoolQuote, type PoolQuoteOutcome } from "./poolQuote";
import { decideByPoolQuote, inlineNote, routedSideInBand } from "./poolQuoteVerdict";
import { MIN_RESERVE_USD, loadUniverse } from "./universe";
import { parsePool } from "./snapshot";
import { classifyLiquidity, getPoolBalances, valueOnchain, verifyingPools, type LiquidityState, type TokenBalance } from "./onchain";
import { QUOTE_CHECK_USD } from "./params";
import { decideByQuote } from "./quoteCheck";
import { WHY_UNAVAILABLE } from "./quoteNotes";
import type { Multiplier, PoolQuoteView, QuoteCheck, QuoteSource, Reference } from "./types";

export type PoolRow = {
  address: string;
  name: string;
  dex: string | null;
  price: number | null;
  perShare: number | null;
  /** 表示する流動性。チェーン上で確かめられたらその値 */
  reserve: number | null;
  /** CoinGecko の表示値 */
  cgReserve: number | null;
  /** null = 確かめていない（$10k 未満） */
  liquidityState: LiquidityState | null;
  vol24: number | null;
  tradesH1: number | null;
  /** 価格差の計算に使う = 残高 $10k 以上 かつ 直近 1 時間に約定がある */
  counted: boolean;
  /** 止まっている（直近 1 時間の約定が 0 件）。価格差から外す */
  idle: boolean;
};

export type TokenDetail = {
  ticker: string;
  /** 会社名（CoinGecko の RWA 一覧の名前） */
  name?: string;
  iconUrl?: string;
  mint: string;
  asOf: number;
  /** 今回の取得に失敗して前回の組を使っている */
  stale: boolean;
  /** 先物の参照が取れていない。参照価格との比較だけ unavailable（プール・倍率・見積もりは出す） */
  refUnavailable: boolean;
  pools: PoolRow[];
  /** 残高 $10k 以上で直近 1 時間に約定があるプールだけでの 1 株あたり価格の最大 − 最小（USD と bps）。該当が 1 件以下なら null（比較できるプールが無い） */
  poolSpread: { usd: number; bps: number; n: number } | null;
  reference: Reference | null;
  /** 誤差幅の内訳と判定（メインのプールについて） */
  judgement: Judgement | null;
  /** 補正後の乖離（bps）とメインのプールの最後の約定の区間 */
  deviationBps: number | null;
  mainLastTrade: string | null;
  /** プール価格での差（bps）。見積もりで置き換わる前の値。参照と同じ時刻のプール価格での差（指示 27）。履歴が足りないとき null */
  poolDeviationBps: number | null;
  /** 参照と同じ時刻（unix 秒）と、その時刻のプール価格（1 株あたり）。履歴が足りないとき null（Warming up） */
  comparedAt: number | null;
  poolAtRefPerShare: number | null;
  /** 範囲外のとき、続いているか（指示 28）。一覧が残した観測 + この画面の判定。watching = 10 分未満（Premium / Discount とは言わない） */
  sustain: Sustain | null;
  /** 乖離の動き（指示 28 第 2 部）: 記録（メモリ内・最大 24 時間）の点・区間・この銘柄の統計。記録は一覧の組み立てが作る */
  history: TokenHistory;
  /** 見積もり（$1,000 の Sell・Buy、1 株あたり。RFQ を除く。約定を保証するものではない）。取れなければ null。source = 出どころ */
  executable: { sell: number | null; buy: number | null; mid: number | null; midDeviationBps: number | null; source?: QuoteSource } | null;
  /** 見積もりの経路に、一覧のプールと同じ DEX があるか。false のとき「This quote does not route through the pools listed below.」。言えないとき null */
  listedRoute: boolean | null;
  /** 判定が differ のとき: 約定の条件を通るプールのうち、一覧のプールと同じ側に範囲外の数（n of m）。無ければ null */
  poolsSameSide: { n: number; m: number } | null;
  /** outside band のとき、見積もりでの確認の結果 */
  quoteCheck: QuoteCheck | null;
  /** メインのプールのアドレスと、表示する流動性（チェーン上で確かめられたらその値） */
  poolAddress: string;
  mainReserve: number | null;
  /** Pool quote（プールの状態から計算。Raydium CLMM だけ）。開いたとき計算する */
  poolQuote: PoolQuoteView | null;
  /** 判定が Pool quote で決まった（チップに「onchain」） */
  onchain: boolean;
  onchainNote?: "routed-closer" | "between" | "within";
  multiplier: Multiplier | null;
  /** 売り見積もり。取れなければ null（「見積もり不可」） */
  quotes: { sell1k: SellQuote | null; sell10k: SellQuote | null; notes: { sell1k: string | null; sell10k: string | null } };
};

type PoolItem = {
  attributes?: Record<string, unknown> & { address?: string; name?: string; pool_created_at?: string };
  relationships?: { base_token?: { data?: { id?: string } }; quote_token?: { data?: { id?: string } }; dex?: { data?: { id?: string } } };
};

export function spreadOf(pools: PoolRow[]): TokenDetail["poolSpread"] {
  const xs = pools.filter((p) => p.counted && p.perShare !== null).map((p) => p.perShare as number);
  if (xs.length < 2) return null;
  const min = Math.min(...xs);
  const max = Math.max(...xs);
  return { usd: max - min, bps: (max / min - 1) * 1e4, n: xs.length };
}

export async function getTokenDetail(ticker: string): Promise<TokenDetail | null> {
  const uni = await loadUniverse();
  const entry = uni.entries.find((e) => e.ticker.toLowerCase() === ticker.toLowerCase());
  if (!entry) return null;

  const [{ snap, fresh }, infos, pools] = await Promise.all([
    snapshotStore().get(),
    mintInfos([entry.mint]),
    cgGet<{ data?: PoolItem[] }>(`/onchain/networks/solana/tokens/${entry.mint}/pools`, { include: "dex", page: 1 }, 120_000),
  ]);
  const info = infos.get(entry.mint) ?? null;
  const m = info?.multiplier ?? null;

  // 表示が $10k 以上のプールだけ、チェーン上の残高を確かめる（10 分キャッシュ）
  const own = (pools.data.data ?? []).filter((d) => d.relationships?.base_token?.data?.id === `solana_${entry.mint}`);
  const toCheck = own.filter((d) => Number(d.attributes?.reserve_in_usd) >= MIN_RESERVE_USD).map((d) => String(d.attributes?.address ?? ""));
  let balances = new Map<string, TokenBalance[] | null>();
  let verifying = new Set<string>();
  try {
    balances = await getPoolBalances(toCheck);
    verifying = verifyingPools(toCheck);
  } catch {
    balances = new Map();
  }

  const rows: PoolRow[] = [];
  for (const d of own) {
    const a = d.attributes ?? {};
    const p = parsePool(a as Parameters<typeof parsePool>[0]);
    const address = String(a.address ?? "");
    let liq: { state: LiquidityState | null; usd: number | null } = { state: null, usd: p.reserve };
    if (toCheck.includes(address)) {
      const bal = balances.get(address) ?? null;
      const qMint = d.relationships?.quote_token?.data?.id?.replace(/^solana_/, "") ?? null;
      const qp = Number(a.quote_token_price_usd);
      const v = bal ? valueOnchain(bal, entry.mint, p.price, { mint: qMint, priceUsd: Number.isFinite(qp) && qp > 0 ? qp : null }) : null;
      liq = classifyLiquidity(p.reserve, v ? v.usd : null, verifying.has(address));
    }
    rows.push({
      address,
      name: String(a.name ?? ""),
      dex: d.relationships?.dex?.data?.id ?? null,
      price: p.price,
      perShare: perShare(p.price, m),
      reserve: liq.usd,
      cgReserve: p.reserve,
      liquidityState: liq.state,
      vol24: p.vol24,
      tradesH1: p.tradesH1,
      counted: (liq.usd ?? 0) >= MIN_RESERVE_USD && p.price !== null && (p.tradesH1 ?? 0) > 0,
      idle: p.tradesH1 === 0,
    });
  }
  rows.sort((a, b) => (b.reserve ?? 0) - (a.reserve ?? 0));

  const ref = snap.refs[entry.rwaId] ?? null;
  const main = snap.pools[entry.poolAddress];
  const mainPs = perShare(main?.price ?? null, m);
  const nowDev = mainPs !== null && ref ? (mainPs / ref.price - 1) * 1e4 : null;
  const flags = qualityFlags(main?.reserve ?? null, main?.tradesH1 ?? null, main?.lastTrade ?? null);
  // 指示 27: 参照と同じ時刻のプール価格で比べる（一覧と同じ）。履歴が足りなければ Warming up
  const hist = priceHistory();
  recordHistory([entry], snap, infos, hist);
  const same = mainPs !== null && ref ? compareAtRef(hist, entry.ticker, snap.asOf, ref.ageSec, ref.price) : null;
  const dev = same ? same.deviationBps : null;
  // 見積もり（いまの値）を参照の時刻に引き戻す倍率 k = p_ref ÷ p_now
  const pullK = same && mainPs !== null && mainPs > 0 ? same.poolAtRef / mainPs : 1;
  const judgement = main ? judge({ deviationBps: nowDev, reference: ref, sameTime: same, thin: flags.thin, old: flags.old }) : null;
  let sell1k: SellQuote | null = null;
  let sell10k: SellQuote | null = null;
  const notes: { sell1k: string | null; sell10k: string | null } = { sell1k: null, sell10k: null };
  let sell1kSource: QuoteSource | undefined;
  if (info && m && main?.price) {
    for (const usd of [1000, 10_000]) {
      // 全体の上限（Busy）などで取れなくても、詳細ページ全体は落とさず、この行だけ Quote unavailable にする
      const r: QuoteResult = await quoteSellRaw(entry.mint, sellAmountRaw(usd, main.price, info.decimals)).catch(() => ({ out: null, reason: "unavailable" as const }));
      const q = r.out === null ? null : summarizeQuote(usd, r.out, main.price, info.decimals, m, ref?.price ?? null);
      if (usd === 1000) {
        sell1k = q;
        sell1kSource = r.source;
        notes.sell1k = r.reason;
      } else {
        sell10k = q;
        notes.sell10k = r.reason;
      }
    }
  }

  // 実際に取引できる価格: $1,000 の Sell（上の見積もり）と Buy。1 株あたり（倍率を入れた値）。Check a trade の Size ladder の $1,000 の行と同じ見積もり
  let executable: TokenDetail["executable"] = null;
  if (info && m && main?.price) {
    const rb: QuoteResult = await quoteBuyRaw(entry.mint, Math.round(QUOTE_CHECK_USD * 1e6)).catch(() => ({ out: null, reason: "unavailable" as const }));
    const buy = rb.out === null ? null : summarizeBuy(QUOTE_CHECK_USD, rb.out, info.decimals, m, null).pricePerShare;
    const sell = sell1k?.receivedPerShare ?? null;
    const mid = sell !== null && buy !== null ? (sell + buy) / 2 : null;
    executable = { sell, buy, mid, midDeviationBps: mid !== null && ref ? (mid / ref.price - 1) * 1e4 : null, source: mergeSources(sell1kSource, rb.source) };
  }
  let shown = judgement;
  let shownDev = dev;
  let quoteCheck: QuoteCheck | null = null;
  if (judgement?.verdict === "outside band" && dev !== null && ref && judgement.bandBps !== null) {
    const es = executable?.sell ?? null;
    const eb = executable?.buy ?? null;
    quoteCheck = {
      ...decideByQuote(judgement.bandBps, ref.price, es === null ? null : es * pullK, eb === null ? null : eb * pullK),
      source: executable?.source,
      ...(pullK !== 1 ? { raw: { sellPerShare: es, buyPerShare: eb } } : {}),
    };
    if (quoteCheck.state === "differ") shown = { ...judgement, verdict: "differ" }; // 一覧と同じ: プールと見積もりは別々の証拠。% はプールのまま
    else if (quoteCheck.state === "confirmed") shownDev = quoteCheck.decidingBps ?? quoteCheck.midDeviationBps;
    else if (quoteCheck.state === "unconfirmed") shown = { ...judgement, verdict: "not comparable", why: WHY_UNAVAILABLE };
  }
  const mainRow = rows.find((r) => r.address === entry.poolAddress);

  // Pool quote（プールの状態から計算。Raydium CLMM だけ）: 開いたとき計算する（2 分キャッシュ）。CoinGecko の DEX が Raydium CLMM 以外と分かっていれば RPC は使わない
  let poolQuote: PoolQuoteView | null = null;
  let onchain = false;
  let onchainNote: TokenDetail["onchainNote"];
  if (info && m && main?.price) {
    if (mainRow?.dex && mainRow.dex !== "raydium-clmm") {
      poolQuote = { state: "unavailable", sellPerShare: null, buyPerShare: null, midPerShare: null, midDeviationBps: null, kind: "unsupported-dex", why: `not a Raydium CLMM pool (${mainRow.dex})` };
    } else {
      const out = await getPoolQuote({ ticker: entry.ticker, pool: entry.poolAddress, mint: entry.mint, poolPrice: main.price, decimals: info.decimals, multiplier: m, reserve: main.reserve ?? 0 }, { depth: true }).catch((): PoolQuoteOutcome => ({ ok: false, fail: { kind: "failed", why: "unavailable" } }));
      poolQuote = poolQuoteView(out, 0, ref?.price ?? 0, true, pullK);
    }
    // 範囲外のとき、Pool quote で判定する（一覧と同じ表）。経路の見積もり（quoteCheck）は注記と表示だけに使う
    if (judgement?.verdict === "outside band" && dev !== null && ref && judgement.bandBps !== null && poolQuote.state === "ok") {
      const d = decideByPoolQuote(judgement.bandBps, ref.price, poolQuote.sellPerShare as number, poolQuote.buyPerShare as number);
      if (d) {
        onchain = true;
        shownDev = d.decidingBps;
        shown = d.state === "inline" ? { ...judgement, verdict: "in band", why: null } : judgement;
        if (d.state === "inline") onchainNote = inlineNote(d.sellDeviationBps, d.buyDeviationBps, judgement.bandBps);
        else if (routedSideInBand(d.state, judgement.bandBps, ref.price, executable?.sell ?? null, executable?.buy ?? null)) onchainNote = "routed-closer";
      }
    }
  }
  // 続いているか: 一覧が残した観測（同じプール）に、この画面の判定を足して数える。この画面は観測を記録しない（記録するのは一覧の組み立てだけ）
  const store = obsStore();
  const sustain =
    shown?.verdict === "outside band" && same && shownDev !== null
      ? sustainWith(store.list(entry.ticker), { t: same.atSec, state: "out", dir: shownDev > 0 ? 1 : -1, devBps: shownDev, bandBps: shown.bandBps, refPrice: ref?.price ?? null, poolAtRef: same.poolAtRef, sellBps: null, buyBps: null, why: null, pool: entry.poolAddress }, store.startedAt)
      : null;
  const listedRoute = executable ? routesThrough(rows.map((r) => r.dex), executable.source) : null;
  const poolsSameSide = ref && judgement?.bandBps != null && dev !== null && shown?.verdict === "differ" ? sameSideCount(rows, ref.price, judgement.bandBps, dev) : null;

  return {
    ticker: entry.ticker,
    name: entry.name,
    iconUrl: entry.iconUrl,
    mint: entry.mint,
    asOf: snap.asOf,
    stale: !fresh || pools.stale,
    refUnavailable: (snap.refsState ?? "ok") === "unavailable",
    pools: rows,
    poolSpread: spreadOf(rows),
    reference: ref,
    judgement: shown,
    deviationBps: shownDev,
    poolDeviationBps: dev,
    comparedAt: same ? same.atSec : null,
    poolAtRefPerShare: same ? same.poolAtRef : null,
    sustain,
    history: historyOf(entry.ticker, store.list(entry.ticker, entry.poolAddress), snap.asOf),
    executable,
    quoteCheck,
    poolAddress: entry.poolAddress,
    mainReserve: mainRow?.reserve ?? null,
    poolQuote,
    onchain,
    onchainNote,
    listedRoute,
    poolsSameSide,
    mainLastTrade: main?.lastTrade ?? null,
    multiplier: m,
    quotes: { sell1k, sell10k, notes },
  };
}
