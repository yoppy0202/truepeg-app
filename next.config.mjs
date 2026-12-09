const dev = process.env.NODE_ENV !== "production";

// Content-Security-Policy: 自分のオリジンだけ。外部のスクリプト・画像・フォント・接続を許さない（フォントは next/font でビルド時に取り込み済み）。
// Next.js は埋め込みの初期化スクリプト（インライン）を使うので script-src に 'unsafe-inline' が要る（nonce 方式は全ページ動的になるため採らない）。
// 開発サーバーだけ、HMR のために 'unsafe-eval' と WebSocket を許す。
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  // 銘柄のアイコン（指示 31）: CoinGecko の既存の応答にある画像の配信元だけ（lib/icon.ts の ICON_HOSTS と同じ。tests/icon.test.ts で一致を確かめる）
  "img-src 'self' data: https://coin-images.coingecko.com",
  "font-src 'self' data:",
  `connect-src 'self'${dev ? " ws: wss:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // 動いている dev サーバーの .next を壊さずに本番ビルドを試すときだけ、NEXT_DIST_DIR で出力先を変える
  async redirects() {
    // 旧 /holdings は Check a trade に統合
    return [{ source: "/holdings", destination: "/check", permanent: false }];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
