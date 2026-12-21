// 画面の用語と 1 行の説明。ツールチップと /glossary は同じ文を使う（正本: WORDING_truepeg_v1.md）。
export const GLOSSARY = [
  ["Price per share", "Pool price divided by the token's multiplier, so it is comparable with one share of the stock."],
  ["Reference price", "Median of the five most-traded perpetual futures for this stock. The ± range (confidence) covers differences between venues and how far the pool price moved around the time of the futures quote."],
  ["Confidence", "The ± range around the reference price. It covers differences between venues and how far the pool price moved around the time of the futures quote."],
  ["Compared at", "The futures reference is about 10 minutes old, so TruePeg compares it with the pool price from the same moment (the time of the latest futures reference), not with the pool price now. The pool's own movement since then is not counted as a gap. Right after a restart there is no price history yet, and the rows say Warming up."],
  ["Watching", "Outside the confidence range, but for less than 10 minutes (reference time). TruePeg's reference price is about 10 minutes old, so a gap that vanishes within a few minutes (futures move first, the pool catches up) cannot be told from a lasting one by a single reading. Once the same-direction gap has lasted 10 minutes without returning inside the range, the row becomes Premium or Discount and shows how long it has lasted. Watching rows are not counted as In line, Premium or Discount."],
  ["Episode", "A stretch of time when a token stayed outside the confidence range in the same direction, from the first reading outside to the first reading back inside (or in the other direction). An episode that lasted 10 minutes or more counts as a premium or discount; a shorter one is called brief. An episode that has not ended is ongoing. One that was already under way when TruePeg's record began shows at least its time. The record is kept in memory for 24 hours and is cleared on restart. Past episodes are not a forecast."],
  ["Pool price", "The price of the pool's last trade (per token). A pool with a large fee, such as 1%, can sit anywhere within the fee's width of the market price without anyone profiting from it, so the pool price alone does not decide a verdict."],
  ["Premium / Discount", "Premium: you could sell above the reference price. Discount: you could buy below the reference price. Decided by the Sell and Buy prices of a Pool quote (or, if none can be computed, a routed quote), not by the last trade and not by the midpoint of Sell and Buy."],
  ["In line", "\"In line\" means the gap is smaller than the confidence range, so it may not be real."],
  ["Within band", "The shaded zone is the reference price ± the confidence range. The thick line runs from the price you would get selling in this pool to the price you would pay buying. The small dot is the last trade."],
  ["Without multiplier", "The gap you would see if the multiplier were ignored, as many trackers do."],
  ["Multiplier", "Set onchain by the issuer. It grows with reinvested dividends and changes with stock splits."],
  ["Next multiplier", "A new multiplier already published onchain, with its activation time."],
  ["Liquidity", "USD value of the tokens in the pool."],
  ["onchain / unverified", "onchain: TruePeg read the pool's token accounts and verified the liquidity figure. unverified: the accounts could not be read, so the displayed figure is shown as is. verifying…: the first read is still running; the displayed figure is shown as is and the verdict follows the usual rules."],
  ["Empty pool", "The pool's token accounts, read onchain, hold under 10% of the displayed liquidity. Liquidity figures can lag for empty concentrated-liquidity pools; TruePeg reads the pool's token accounts onchain."],
  ["Low liquidity", "Under $50k in the main pool. Prices here move easily and may not be tradable at size."],
  ["Stale price", "Few recent trades (the last one over 30 minutes ago, or under 5 in the last hour): the pool price may be out of date, so TruePeg does not judge it."],
  ["quote-checked", "A verdict that was checked against a $1,000 Jupiter quote (Sell and Buy, price per share after the multiplier), not only the CoinGecko pool price. If no quote can be had (no route or busy), the row is Not comparable (quote unavailable) and no % is shown. Premium means the quote's Sell is above the reference range; Discount means its Buy is below it. If neither is, the verdict is Pool and quote differ."],
  ["Pool and quote differ", "Used only when no Pool quote can be computed. The pool's last trade is outside the confidence range, but a routed $1,000 quote's Sell is not above the reference range and its Buy is not below it. The last trade is an actual fill; the quote is not a guaranteed fill. TruePeg does not round either to the other and shows both."],
  ["Quote", "A Jupiter route and price for $1,000 (Sell and Buy, per share after the multiplier), with RFQ market-maker routes excluded. It is an estimate of a route, not a guaranteed fill."],
  ["Pool quote", "A $1,000 Sell and Buy computed from the pool's own state, read onchain (Raydium CLMM pools only), with the pool's fee included. It is not the last trade and not a route. It is computed from pool state: stock tokens carry issuer controls (Token-2022 Pausable and TransferHook), so a quantity that passes in the calculation may not trade for real."],
  ["onchain (verdict)", "A verdict decided by the Pool quote rather than by the last trade. When the last trade is outside the confidence range: Premium if the Pool quote's Sell is above the reference range (the % is the Sell against the reference), Discount if its Buy is below it (the % is the Buy), otherwise In line, with the note that the reference sits between this pool's sell and buy prices (the pool fee is shown). Different from quote-checked, which uses a routed Jupiter quote."],
  ["Reference may be lagging", "At least 3 tokens are quote-checked as Premium (or at least 3 as Discount) in the same refresh. The futures reference is about 10 minutes old, so a market-wide move can look like a gap until the reference catches up. This is a note only; the verdicts are not changed."],
  ["Market hours", "US stock market hours (regular and extended). Outside them, some venues trade overnight and on weekends, but thinly. TruePeg compares against futures, which trade 24/7 either way."],
  ["Updated", "Pool prices and futures are taken together at this time."],
  ["Price spread across pools", "Highest minus lowest price among active pools with at least $10k liquidity."],
  ["vs reference price", "The quote's price per share against the reference price. Sell: negative means you receive less than the reference. Buy: positive means you pay more."],
  ["Price impact", "How far the quote at this size moves from the main pool's current price per share. It grows with size: negative when selling, positive when buying."],
  ["Unreliable pool price", "The main pool's price per share is 20% or more away from the reference price. The pool is probably empty or stale; do not read its price as a market price."],
  ["Onchain balance", "The token amount stored onchain. It does not change when the multiplier changes."],
  ["Displayed balance (shares)", "Onchain balance × multiplier. This is what wallets show."],
  ["Pools paired against it", "Pools where another token (often a memecoin) is priced in this stock token instead of SOL or USDC."],
  ["Turnover vs liquidity", "24h volume of the pools paired against this token, divided by the token's own USD liquidity. High values mean heavy flow through a small pool."],
  ["Quote age", "Seconds since a futures market last traded. CoinGecko republishes each futures row about every 10 minutes."],
  ["Txn (1h)", "Number of trades (buys plus sells) in the pool in the last hour."],
] as const;

export type Term = (typeof GLOSSARY)[number][0];

/** 日本語の用語名と説明。キーは英語の用語（Term）で、足りなくても余っても型エラー。訳語は WORDING_truepeg_ja_v1.md の表に従う。
 *  しきい値の数字は英語の文と同じ値（tests/docs.test.ts が lib/params.ts と突き合わせる） */
export const GLOSSARY_JA: Record<Term, readonly [string, string]> = {
  "Price per share": ["1 株あたりの価格", "プールの価格を、そのトークンの倍率で割った値です。株 1 株と比べられます。"],
  "Reference price": ["参照価格", "このトークンの元の株について、出来高の多い無期限先物 5 市場の中央値です。± の範囲（信頼幅）は、市場間の差と、先物の時刻の前後でプール価格が動いた幅を含みます。"],
  Confidence: ["信頼幅", "参照価格の前後の ± の範囲です。市場間の差と、先物の時刻の前後でプール価格が動いた幅を含みます。"],
  "Compared at": ["比較した時刻", "先物の参照価格は約 10分前の値なので、TruePeg は「いまのプール価格」ではなく、同じ時刻（最新の先物の参照の時刻）のプール価格と比べます。その後のプール自身の値動きは、乖離に数えません。再起動の直後は価格の履歴がまだ無く、行は Warming up（準備中）になります。"],
  "Pool price": ["プール価格", "プールの最後の約定の価格（トークン 1 枚あたり）です。手数料の大きいプール（たとえば 1%）は、市場価格から手数料の幅の中のどこにあっても、誰も利益を得られないので、プール価格だけでは判定を決めません。"],
  Watching: ["観察中", "信頼幅の外ですが、まだ参照の時刻で 10分に届いていない状態です。TruePeg の参照価格は約 10分古い値なので、数分で消えるずれ（先物が先に動き、プールが遅れて追いつく）と、続いている乖離は、1回の観測では見分けられません。同じ向きの範囲外が、範囲内に戻らないまま 10分続いたら、割高・割安になり、続いている時間が出ます。観察中の行は、範囲内・割高・割安には数えません。"],
  Episode: ["区間（エピソード）", "銘柄が信頼幅の外に、同じ向きで出ていた時間のまとまりです。範囲外の最初の観測から、範囲内（または逆向き）に戻った最初の観測までを指します。10分以上続いた区間は割高・割安に数え、それより短いものは「短い逸脱（brief）」です。まだ終わっていないものは「続いている（ongoing）」。TruePeg の記録が始まったときにすでに続いていた区間は、時間に「少なくとも」を付けます。記録はメモリに 24時間分だけあり、再起動で消えます。過去の区間であり、予測ではありません。"],
  "Premium / Discount": ["割高 / 割安", "割高は、参照価格より高く売れること。割安は、参照価格より安く買えることです。Pool quote（計算できないときは経路の見積もり）の Sell と Buy で決め、最後の約定や、Sell と Buy の中央では決めません。"],
  "In line": ["範囲内", "「範囲内」は、差が信頼幅より小さく、本物の差とは言えないことを表します。"],
  "Within band": ["信頼幅の中の位置", "帯は、参照価格 ± 信頼幅の範囲です。太い線は、このプールで売るときの価格から買うときの価格まで。小さな点は最後の約定です。"],
  "Without multiplier": ["倍率を無視した場合", "多くの追跡サイトのように、倍率を無視したときに見える差です。"],
  Multiplier: ["倍率", "発行元がオンチェーンで設定します。配当の再投資で増え、株式分割で変わります。"],
  "Next multiplier": ["次の倍率", "すでにオンチェーンで公表されている新しい倍率と、その有効になる時刻です。"],
  Liquidity: ["流動性", "プールにあるトークンの USD 換算の価値です。"],
  "onchain / unverified": ["オンチェーン / 未確認", "オンチェーン: プールのトークン口座を TruePeg が読み、流動性の額を確かめました。未確認: 口座を読めなかったため、表示されている額をそのまま出しています。確認中…: 最初の読み取りが終わっていないため、表示されている額を出し、判定は通常の規則に従います。"],
  "Empty pool": ["プールが空", "オンチェーンで読んだプールのトークン口座に、表示されている流動性の 10% 未満しかありません。集中流動性のプールが空になっても、流動性の数字が遅れて残ることがあるため、TruePeg はプールのトークン口座をオンチェーンで読みます。"],
  "Low liquidity": ["流動性が低い", "メインのプールが $50k未満です。価格が動きやすく、この金額では取引できないことがあります。"],
  "Stale price": ["価格が古い", "最近の約定が少なく（最後の約定が 30分より前、または直近 1時間に 5件未満）、プールの価格が古い可能性があるため、TruePeg は判定しません。"],
  "quote-checked": ["見積もりで確認済み", "CoinGecko のプール価格だけでなく、$1,000の Jupiter の見積もり（売りと買い、倍率後の 1 株あたりの価格）でも確かめた判定です。見積もりが取れないとき（経路なし、または混雑）は、比較不可（見積もりを取得できません）になり、% は出しません。見積もりの Sell が参照価格の範囲より高ければ割高、Buy が範囲より低ければ割安です。どちらでもないときは、「プールと見積もりが不一致」になります。"],
  "Pool and quote differ": ["プールと見積もりが不一致", "Pool quote が計算できないときだけ使います。プールの最後の約定は信頼幅の外ですが、経路の $1,000 の見積もりは、Sell が参照価格の範囲より高くなく、Buy も範囲より低くありません。最後の約定は実際の約定、見積もりは約定を保証しないものです。TruePeg はどちらかに丸めず、両方を表示します。"],
  "Quote": ["見積もり", "Jupiter の $1,000 の経路と価格（売りと買い、倍率後の 1 株あたり）。RFQ のマーケットメイカー経由は除きます。経路の見積もりであり、約定を保証するものではありません。"],
  "Pool quote": ["Pool quote（プールの状態から計算）", "プール自身の状態をオンチェーンで読み、手数料を含めて計算した、$1,000 の売りと買いです（Raydium CLMM のプールだけ）。最後の約定でも、経路の見積もりでもありません。プールの状態から計算した値です。株トークンには発行体が取引を止められる仕組み（Token-2022 の Pausable・TransferHook）があり、計算上は通る数量でも、実際の取引が通るとは限りません。"],
  "onchain (verdict)": ["オンチェーンで確認（判定）", "最後の約定ではなく、Pool quote で決めた判定です。最後の約定が信頼幅の外のとき、Pool quote の Sell が参照価格の範囲より高ければ割高（% は Sell と参照価格の差）、Buy が範囲より低ければ割安（% は Buy の差）、どちらでもなければ「範囲内」で、参照価格はこのプールの売値と買値の間にある、という注記（プールの手数料つき）が付きます。経路の Jupiter の見積もりで確かめた「見積もりで確認済み」とは別です。"],
  "Reference may be lagging": ["参照価格が遅れている可能性", "同じ更新で、見積もりで確認済みの割高が 3 銘柄以上（または割安が 3 銘柄以上）あります。先物の参照価格は約 10分前のものなので、市場全体が動くと、参照価格が追いつくまで差があるように見えることがあります。これは注意書きだけで、判定は変えていません。"],
  "Market hours": ["市場の時間", "米国株式市場の取引時間（通常取引と時間外取引）です。その外でも、一部の取引所・ATS では夜間や週末に取引がありますが、売買は薄くなります。TruePeg は 24時間動く先物と比べます。"],
  Updated: ["更新", "プール価格と先物を、この時刻にまとめて取得しています。"],
  "Price spread across pools": ["プール間の価格差", "流動性 $10k以上の有効なプールの中で、最高の価格から最低の価格を引いた差です。"],
  "vs reference price": ["参照価格との差", "見積もりの 1 株あたりの価格を、参照価格と比べた差です。売り: マイナスは、参照価格より少なく受け取ることを表します。買い: プラスは、参照価格より多く支払うことを表します。"],
  "Price impact": ["価格への影響", "この金額の見積もりが、メインのプールの今の 1 株あたりの価格からどれだけ動くかです。金額が大きいほど大きくなり、売りはマイナス、買いはプラスになります。"],
  "Unreliable pool price": ["プール価格が不確か", "メインのプールの 1 株あたりの価格が、参照価格から 20% 以上離れています。プールが空か、価格が古い可能性が高く、市場価格として読まないでください。"],
  "Onchain balance": ["オンチェーンの残高", "オンチェーンに保存されているトークンの数量です。倍率が変わっても変わりません。"],
  "Displayed balance (shares)": ["表示される残高（株数）", "オンチェーンの残高 × 倍率です。ウォレットに表示される数量です。"],
  "Pools paired against it": ["これを建値にしたプール", "ほかのトークン（多くはミームコイン）の価格が、SOL や USDC ではなく、この株トークンで決まるプールです。"],
  "Turnover vs liquidity": ["流動性に対する出来高", "このトークンを建値にしたプールの 24時間の出来高を、トークン自身の USD 流動性で割った値です。高いと、小さなプールに大きな取引が流れていることを表します。"],
  "Quote age": ["価格の古さ", "先物市場が最後に約定してからの秒数です。CoinGecko は先物の各行を約 10分ごとに更新します。"],
  "Txn (1h)": ["約定数（1時間）", "直近 1時間にプールで成立した取引（買いと売りの合計）の数です。"],
};

const MAP: Record<string, string> = Object.fromEntries(GLOSSARY);

/** 用語 → 1 行の説明（ツールチップ用）。未登録なら undefined。lang を省くと英語 */
export const tip = (term: Term | string, lang: "en" | "ja" = "en"): string | undefined =>
  lang === "ja" ? (GLOSSARY_JA as Record<string, readonly [string, string]>)[term]?.[1] ?? MAP[term] : MAP[term];

/** 用語名の表示（日本語に無ければ英語） */
export const termLabel = (term: Term | string, lang: "en" | "ja" = "en"): string =>
  lang === "ja" ? (GLOSSARY_JA as Record<string, readonly [string, string]>)[term]?.[0] ?? term : term;
