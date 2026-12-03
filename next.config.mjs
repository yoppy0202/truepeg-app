/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // 動いている dev サーバーの .next を壊さずに本番ビルドを試すときだけ、NEXT_DIST_DIR で出力先を変える
  async redirects() {
    // 旧 /holdings は Check a trade に統合
    return [{ source: "/holdings", destination: "/check", permanent: false }];
  },
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
