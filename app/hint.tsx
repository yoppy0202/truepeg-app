"use client";

import { useId } from "react";

/** ホバー・フォーカスで出る短い説明（tip）。キーボードで触れる（tabIndex=0）。Esc の扱いは付けず、フォーカスを外せば消える。
 *  children = 触れる部分（チップなど）。text が空なら tip なしでそのまま出す */
export function Hint({ text, children, className = "" }: { text: string | null | undefined; children: React.ReactNode; className?: string }) {
  const id = useId();
  if (!text) return <>{children}</>;
  return (
    <span className={`hint ${className}`.trim()} tabIndex={0} aria-describedby={id}>
      {children}
      <span role="tooltip" id={id} className="hint-pop">{text}</span>
    </span>
  );
}
