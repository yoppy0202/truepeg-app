import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

// ビルド時に取り込んで自分のサーバーから配る（実行時に Google へは問い合わせない）
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });

export const metadata: Metadata = {
  title: "TruePeg — corrected fair value for tokenized stocks",
  description: "Per-share price of Solana tokenized stocks, corrected by the on-chain multiplier and shown with a confidence range.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
