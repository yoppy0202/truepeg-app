// プールへの確認用リンクと、プール名・DEX 名の表示。サーバー専用の import を持たない（画面から読む）。
// リンク先は取引の画面ではなく、データを確かめる画面（GeckoTerminal = CoinGecko の画面）。売買画面（pump.fun や DEX）へは付けない。

/** Solana のアドレス（base58、32〜44 文字）の形。リンクを作る前に確かめる */
const ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isAddress = (s: string | null | undefined): s is string => !!s && ADDRESS_RE.test(s);

/** GeckoTerminal のプールのページ。アドレスの形が外れていれば null（リンクを付けない） */
export function geckoPoolUrl(address: string | null | undefined): string | null {
  return isAddress(address) ? `https://www.geckoterminal.com/solana/pools/${address}` : null;
}

export const GECKO_LINK_TITLE = "View this pool on GeckoTerminal";

/** 先頭 4…末尾 4 */
export function shortAddr(a: string): string {
  return a.length > 10 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a;
}

/** CoinGecko が返す名前が [invalid] や空のとき、そのまま出さず「(unnamed token) · ミントの先頭 4…末尾 4」にする。
 *  名前は "<トークン> / <建値>" の形。トークンの部分だけを置き換える。ミントが分からなければ印だけ */
export function displayPoolName(name: string, baseMint: string | null, unnamed = "(unnamed token)"): string {
  const parts = name.split(" / ");
  const head = (parts[0] ?? "").trim();
  if (head !== "" && head.toLowerCase() !== "[invalid]") return name;
  const label = baseMint ? `${unnamed} · ${shortAddr(baseMint)}` : unnamed;
  return [label, ...parts.slice(1)].join(" / ");
}

/** DEX の表示名。CoinGecko の id から。分からないものは id のまま */
const DEX_NAMES: Record<string, string> = {
  "pump-fun": "Pump.fun",
  pumpswap: "PumpSwap",
  raydium: "Raydium",
  "raydium-clmm": "Raydium CLMM",
  "raydium-cp": "Raydium CPMM",
  orca: "Orca",
  meteora: "Meteora",
  "meteora-dlmm": "Meteora DLMM",
  byreal: "Byreal",
};
export const dexName = (id: string | null | undefined): string => (id ? (DEX_NAMES[id] ?? id) : "—");
