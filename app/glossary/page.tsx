import { Footer, Nav } from "@/app/nav";
import { GLOSSARY } from "@/lib/glossary";

export const metadata = { title: "Glossary", description: "One line for every term used on TruePeg: premium, discount, confidence, multiplier, onchain liquidity and more." };

export default function GlossaryPage() {
  return (
    <main>
      <Nav />
      <h1>Glossary</h1>
      <p className="sub">The terms used on TruePeg. Hover any underlined term on another page to see the same line.</p>
      <dl className="glossary">
        {GLOSSARY.map(([term, text]) => (
          <div key={term} id={term.toLowerCase().replace(/[^a-z0-9]+/g, "-")}>
            <dt>{term}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
      <p className="notes">
        Percentages are shown with two decimals and a sign (+0.35%, −0.03%). Futures are not the spot fair price of a stock; they are a 24/7 reference. Nothing here is financial advice.
      </p>
      <Footer />
    </main>
  );
}
