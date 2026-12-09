import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { Prefs } from "@/app/i18n";
import { Footer, Header } from "@/app/nav";
import { StatusProvider } from "@/app/status";
import "./globals.css";

// ビルド時に取り込んで自分のサーバーから配る（実行時に Google へは問い合わせない）
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });

export const metadata: Metadata = {
  title: { default: "TruePeg — is that premium real?", template: "%s · TruePeg" },
  description: "Per-share price of Solana tokenized stocks, corrected by the onchain multiplier and shown with a confidence range. Read-only; no wallet connection.",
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
