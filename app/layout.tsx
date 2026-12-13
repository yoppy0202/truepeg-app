import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { Prefs } from "@/app/i18n";
import { Footer, Header } from "@/app/nav";
import { StatusProvider } from "@/app/status";
import "./globals.css";

// ビルド時に取り込んで自分のサーバーから配る（実行時に Google へは問い合わせない）
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });

const TITLE = "TruePeg — is that premium real?";
const DESCRIPTION = "Is that premium real? TruePeg compares tokenized stocks on Solana with 24/7 futures at the same moment, and calls a premium or discount only after it has lasted 10 minutes.";

export const metadata: Metadata = {
  // 公開 URL が決まったら SITE_URL（サーバー側の環境変数）に入れる。入れるまで、OGP の画像は相対のまま
  ...(process.env.SITE_URL ? { metadataBase: new URL(process.env.SITE_URL) } : {}),
  title: { default: TITLE, template: "%s · TruePeg" },
  description: DESCRIPTION,
  openGraph: { type: "website", siteName: "TruePeg", title: TITLE, description: DESCRIPTION, images: [{ url: "/og.png", width: 1200, height: 630, alt: "TruePeg — is that premium real?" }] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: ["/og.png"] },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // data-theme と lang は /theme-init.js が描画の前に入れる（サーバーの出力と違うので suppressHydrationWarning）
    <html lang="en" data-theme="auto" className={inter.variable} suppressHydrationWarning>
      <head>
        {/* 自分のオリジンの外部ファイル。インラインにしないので、CSP の script-src 'self' のまま動く */}
        <script src="/theme-init.js" />
      </head>
      <body>
        <Prefs>
          <StatusProvider>
            <Header />
            {children}
            <Footer />
          </StatusProvider>
        </Prefs>
      </body>
    </html>
  );
}
