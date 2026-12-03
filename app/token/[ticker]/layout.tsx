import type { Metadata } from "next";

export async function generateMetadata({ params }: { params: Promise<{ ticker: string }> }): Promise<Metadata> {
  const { ticker } = await params;
  const t = decodeURIComponent(ticker);
  return { title: t, description: `${t} on Solana: every pool, the price spread across pools, the reference price sources and the multiplier.` };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
