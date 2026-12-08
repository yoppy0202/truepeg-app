// 指示 25: lib/clmm.ts の検証用の固定データを取る（読み取りだけ。署名・送信なし）。
// 5 プールの口座の生データ（プール・AmmConfig・mint 2 つ・tick 配列の前後 8 本ずつ・ビットマップ拡張）を同じスロットで読み、
// 直後に Jupiter（Raydium CLMM だけ）の $1,000 の Sell / Buy の応答（outAmount・feeBps など）を保存する。
// 使い方: node scripts/capture_clmm_fixtures.mjs <board.json のパス>
// 上限: RPC 20 回・Jupiter 10 回。RPC は SOLANA_RPC_URL（無ければ公開の mainnet-beta）。URL は出力に書かない。
import crypto from "node:crypto";
import fs from "node:fs";

const RPC = process.env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";
const CLMM = process.argv[3] === "--byreal" ? "REALQqNEomY6cQGZJUGwywTBD2UmDT32rZcNnfxQ5N2" : "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const TICKERS = ["NVDAx", "QQQx", "CRCLx", "GOOGLx", "AMZNx"];
const WINDOW = 8;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const budget = { rpc: 0, jupiter: 0 };

const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const b58 = (buf) => {
  let n = BigInt("0x" + (buf.toString("hex") || "0"));
  let s = "";
  while (n > 0n) { s = A[Number(n % 58n)] + s; n /= 58n; }
  for (const b of buf) { if (b === 0) s = "1" + s; else break; }
  return s;
};
const unb58 = (s) => {
  let n = 0n;
  for (const c of s) n = n * 58n + BigInt(A.indexOf(c));
  let h = n.toString(16);
  if (h.length % 2) h = "0" + h;
  const buf = Buffer.from(h === "0" ? "" : h, "hex");
  let z = 0;
  for (const c of s) { if (c === "1") z++; else break; }
  return Buffer.concat([Buffer.alloc(z), buf]);
};
const P = 2n ** 255n - 19n;
const pw = (b, e) => { let r = 1n; b %= P; while (e > 0n) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; e >>= 1n; } return r; };
const inv = (a) => pw(((a % P) + P) % P, P - 2n);
const D = (-121665n * inv(121666n)) % P;
function onCurve(buf) {
  const t = Buffer.from(buf); t[31] &= 0x7f;
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(t[i]);
  if (y >= P) return false;
  const y2 = (y * y) % P;
  const x2 = (((y2 - 1n + P) % P) * inv((D * y2 + 1n) % P)) % P;
  return x2 === 0n || pw(x2, (P - 1n) / 2n) === 1n;
}
function pda(seeds, program) {
  for (let bump = 255; bump >= 0; bump--) {
    const h = crypto.createHash("sha256").update(Buffer.concat([...seeds, Buffer.from([bump]), unb58(program), Buffer.from("ProgramDerivedAddress")])).digest();
    if (!onCurve(h)) return b58(h);
  }
  throw new Error("no pda");
}
async function getMultiple(addresses) {
  if (budget.rpc >= 20) throw new Error("RPC budget");
  budget.rpc++;
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getMultipleAccounts", params: [addresses, { encoding: "base64" }] }) });
  await sleep(1500);
  const j = await r.json().catch(() => null);
  if (!j?.result) throw new Error(`RPC ${r.status}`);
  return { slot: j.result.context.slot, accounts: j.result.value.map((a) => (a ? { owner: a.owner, data: a.data[0] } : null)) };
}
async function jup(extra, inM, outM, amount) {
  if (budget.jupiter >= 10) throw new Error("Jupiter budget");
  budget.jupiter++;
  const r = await fetch(`https://api.jup.ag/swap/v2/order?inputMint=${inM}&outputMint=${outM}&amount=${amount}${extra}`, { headers: { accept: "application/json" } });
  const j = await r.json().catch(() => null);
  await sleep(2300);
  return { status: r.status, inAmount: j?.inAmount ?? null, outAmount: j?.outAmount ?? null, feeBps: j?.feeBps ?? null, feeMint: j?.feeMint ?? null, platformFee: j?.platformFee ?? null, router: j?.router ?? null, priceImpact: j?.priceImpact ?? null, labels: (j?.routePlan ?? []).map((p) => p?.swapInfo?.label).filter(Boolean), percents: (j?.routePlan ?? []).map((p) => p?.percent) };
}
const RESTRICT = "&excludeRouters=jupiterz,dflow,okx&excludeDexes=Riptide,GoonFi+V2,BisonFi,ZeroFi,Scorch,Manifest,Denali,Hadron,Deriverse,Raydium,Whirlpool,Meteora+DLMM,Meteora+DAMM+v2,Byreal,Flint,Obric+V2,HumidiFi,SolFi,SolFi+V2,Tessera+V,Lifinity+V2,Orca+V2,Phoenix,Pancake+Swap";

const boardPath = process.argv[2];
if (!boardPath) throw new Error("usage: node scripts/capture_clmm_fixtures.mjs <board.json> [--byreal <プールのアドレス>...]");
const board = JSON.parse(fs.readFileSync(boardPath, "utf8"));
// 指示 28: --byreal のとき、Byreal（Raydium CLMM の派生。プログラム ID だけが違う）のプールを同じ形で取る。
// 銘柄は board.json の行から、プールのアドレスは引数で指定する（ticker:プール）。Jupiter の制限は Byreal だけを残す
const byreal = process.argv[3] === "--byreal";
const RESTRICT_USED = byreal ? RESTRICT.replace(",Byreal", "") + ",Raydium+CLMM,PancakeSwap,BinaryFi" : RESTRICT;
const targets = byreal ? process.argv.slice(4).map((x) => x.split(":")) : TICKERS.map((t) => [t, null]);
const out = { capturedAt: new Date().toISOString(), program: CLMM, jupiterRestrict: RESTRICT_USED, pools: [] };
for (const [tk, poolOverride] of targets) {
  const row = { ...board.rows.find((r) => r.ticker === tk) };
  if (poolOverride) row.poolAddress = poolOverride;
  const first = await getMultiple([row.poolAddress]);
  const d = Buffer.from(first.accounts[0].data, "base64");
  const spacing = d.readUInt16LE(235);
  const tickCurrent = d.readInt32LE(269);
  const w = 60 * spacing;
  const base = Math.floor(tickCurrent / w) * w;
  const starts = [];
  for (let k = -WINDOW; k <= WINDOW; k++) starts.push(base + k * w);
  const be = (s) => { const b = Buffer.alloc(4); b.writeInt32BE(s); return b; };
  const arrAddr = starts.map((s) => pda([Buffer.from("tick_array"), unb58(row.poolAddress), be(s)], CLMM));
  const extAddr = pda([Buffer.from("pool_tick_array_bitmap_extension"), unb58(row.poolAddress)], CLMM);
  const cfgAddr = b58(d.subarray(9, 41)), m0 = b58(d.subarray(73, 105)), m1 = b58(d.subarray(105, 137));
  const rest = await getMultiple([row.poolAddress, cfgAddr, m0, m1, extAddr, ...arrAddr]);
  // Jupiter は RPC の直後（同じ時刻とみなす）
  const stockIsToken0 = m0 === row.mint;
  const dec = (rest.accounts[0] && Buffer.from(rest.accounts[0].data, "base64")) ?? d;
  const stockDec = stockIsToken0 ? dec[233] : dec[234];
  const sellRaw = Math.round((1000 / row.poolPrice) * 10 ** stockDec);
  const buyRaw = 1000 * 1e6;
  const sell = await jup(RESTRICT_USED, row.mint, USDC, sellRaw);
  const buy = await jup(RESTRICT_USED, USDC, row.mint, buyRaw);
  out.pools.push({
    ticker: tk,
    pool: row.poolAddress,
    mint: row.mint,
    multiplier: row.multiplier.effective,
    slot: rest.slot,
    poolPriceUsed: row.poolPrice,
    stockIsToken0,
    config: { address: cfgAddr, data: rest.accounts[1]?.data ?? null },
    poolAccount: rest.accounts[0],
    mints: { [m0]: rest.accounts[2]?.data ?? null, [m1]: rest.accounts[3]?.data ?? null },
    bitmapExtension: { address: extAddr, account: rest.accounts[4] },
    tickArrays: starts.map((s, i) => ({ start: s, address: arrAddr[i], account: rest.accounts[5 + i] })),
    sellRaw,
    buyRaw,
    jupiter: { sell, buy },
  });
  console.log(tk, "slot", rest.slot, "arrays found", rest.accounts.slice(5).filter(Boolean).length, "/", starts.length, "ext", rest.accounts[4] ? "exists" : "none", "| jup", sell.outAmount, buy.outAmount, "feeBps", sell.feeBps, buy.feeBps, sell.labels.join(">"), "/", buy.labels.join(">"));
}
out.budget = budget;
fs.writeFileSync(byreal ? "tests/fixtures/byreal_pools.json" : "tests/fixtures/clmm_pools.json", JSON.stringify(out));
console.log("budget", budget);
