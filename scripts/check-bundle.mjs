// ビルド後に、利用者へ配られるファイルにキーや環境変数名が入っていないことを確かめる（npm run check:bundle）。
// 見るもの: <distDir>/static（クライアントの JS・CSS）と、<distDir>/server/app の静的に作られたページ（html・rsc）。
// 一致した値は表示しない（ファイル名と種類だけ）。環境変数の実際の値は、process.env と .env.local から読む（あれば）。
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const dist = process.env.NEXT_DIST_DIR || ".next";
const roots = [join(dist, "static"), join(dist, "server", "app")];
const exts = new Set([".js", ".css", ".html", ".rsc", ".json", ".txt", ".map", ".meta", ".body"]);

function envValues() {
  const out = {};
  for (const name of ["COINGECKO_API_KEY", "SOLANA_RPC_URL"]) if (process.env[name]) out[name] = process.env[name].trim();
  if (existsSync(".env.local")) {
    for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*(COINGECKO_API_KEY|SOLANA_RPC_URL)\s*=\s*(.*)$/);
      if (m && !out[m[1]]) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
    }
  }
  return out;
}

function* walk(dir) {
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (exts.has(p.slice(p.lastIndexOf(".")))) yield p;
  }
}

const values = envValues();
// 値そのものと、URL のパス・クエリの中の長い部分（キーが URL に入る形）
const needles = [];
for (const [name, v] of Object.entries(values)) {
  if (v.length >= 6) needles.push([`${name} の値`, v]);
  try {
    const u = new URL(v);
    for (const s of [...u.pathname.split("/"), ...u.searchParams.values()]) if (s.length >= 8) needles.push([`${name} の URL の一部`, s]);
  } catch {
    // URL でない値はそのまま
  }
}
const fixed = [
  ["CG- で始まるキーの形", /CG-[A-Za-z0-9_-]{8,}/],
  ["COINGECKO_API_KEY（変数名）", /COINGECKO_API_KEY/],
  ["SOLANA_RPC_URL（変数名）", /SOLANA_RPC_URL/],
  ["x-cg-pro-api-key（ヘッダ名）", /x-cg-pro-api-key/i],
];

let files = 0;
const problems = [];
for (const root of roots) {
  for (const f of walk(root)) {
    files++;
    const text = readFileSync(f, "utf8");
    for (const [label, re] of fixed) if (re.test(text)) problems.push(`${f}: ${label}`);
    for (const [label, s] of needles) if (text.includes(s)) problems.push(`${f}: ${label}`);
  }
}

// NEXT_PUBLIC_ の環境変数を使っていない（使うとビルド時にクライアントへ埋め込まれる）
const src = ["app", "lib", "next.config.mjs", "render.yaml", ".env.example"];
function* walkSrc(p) {
  if (!existsSync(p)) return;
  if (!statSync(p).isDirectory()) return yield p;
  for (const f of readdirSync(p)) yield* walkSrc(join(p, f));
}
for (const s of src) for (const f of walkSrc(s)) if (/NEXT_PUBLIC_/.test(readFileSync(f, "utf8"))) problems.push(`${f}: NEXT_PUBLIC_ を使っている`);

if (files === 0) {
  console.error(`check:bundle: ${roots.join(", ")} にファイルがありません。先に npm run build してください`);
  process.exit(2);
}
const checked = Object.keys(values).length;
if (problems.length) {
  console.error(`check:bundle: NG（${problems.length} 件）`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`check:bundle: OK（${files} ファイルを確認。環境変数の値 ${checked} 件との照合あり。NEXT_PUBLIC_ の使用なし）`);
