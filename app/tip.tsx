import { tip, type Term } from "@/lib/glossary";

/** 専門用語。ホバーで 1 行の説明を出す（同じ文が /glossary にある） */
export function Term({ t, children }: { t: Term; children?: React.ReactNode }) {
  return (
    <span className="tip" title={tip(t)}>
      {children ?? t}
    </span>
  );
}
