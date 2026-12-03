import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TruePeg — corrected fair value for tokenized stocks",
  description: "Per-share price of Solana tokenized stocks, corrected by the on-chain multiplier and shown with a confidence range.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
