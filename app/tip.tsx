"use client";

import { useT } from "@/app/i18n";
import { termLabel, tip, type Term } from "@/lib/glossary";

/** 専門用語。ホバーで 1 行の説明を出す（同じ文が /glossary にある）。表示の言語に合わせて訳す */
export function Term({ t: term, children }: { t: Term; children?: React.ReactNode }) {
  const { lang } = useT();
  return (
    <span className="tip" title={tip(term, lang)}>
      {children ?? termLabel(term, lang)}
    </span>
  );
}
