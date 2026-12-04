"use client";

import { useT } from "@/app/i18n";
import { GLOSSARY, termLabel, tip } from "@/lib/glossary";

export function GlossaryView() {
  const { t, lang } = useT();
  return (
    <main>
      <h1>{t("gl.title")}</h1>
      <p className="lead">{t("gl.sub")}</p>
      <dl className="glossary">
        {GLOSSARY.map(([term]) => (
          <div key={term} id={term.toLowerCase().replace(/[^a-z0-9]+/g, "-")}>
            <dt>{termLabel(term, lang)}</dt>
            <dd>{tip(term, lang)}</dd>
          </div>
        ))}
      </dl>
      <p className="notes">{t("gl.note")}</p>
    </main>
  );
}
