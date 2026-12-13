// 一覧の「参照価格 ± 範囲」の列: バーの右に、その行の信頼幅を数字で出す（指示 32 第 1 部）
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BoardTable, Cards } from "@/app/boardTable";
import { dynamic, translate, type Key } from "@/lib/i18n";
import type { BoardRow } from "@/lib/types";

const tt = { t: (k: Key, v?: Record<string, string | number>) => translate("en", k, v), d: (s: string | null | undefined) => dynamic("en", s), lang: "en" as const };
const row = (o: Partial<BoardRow>): BoardRow =>
  ({ ticker: "T", mint: "m", verdict: "in band", deviationBps: -81, poolDeviationBps: -81, bandBps: 85, liquidityState: "onchain", quote: null, spark: [], ...o }) as unknown as BoardRow;

describe("一覧: 信頼幅の数字", () => {
  it("表・カードとも、バーの右に ±幅（その行の bandBps）が出る", () => {
    const rows = [row({ ticker: "AAA", bandBps: 85 }), row({ ticker: "BBB", mint: "n", bandBps: 20 })];
    const table = renderToStaticMarkup(createElement(BoardTable, { rows, tt, sort: { key: "default", dir: "asc" } as never, onSort: () => undefined }));
    const cards = renderToStaticMarkup(createElement(Cards, { rows, tt }));
    for (const html of [table, cards]) {
      expect(html).toContain('class="wb-band" translate="no">±0.85%<');
      expect(html).toContain('class="wb-band" translate="no">±0.20%<');
    }
  });
  it("幅が無い行（比較不可）には出さない", () => {
    const html = renderToStaticMarkup(createElement(Cards, { rows: [row({ bandBps: null as never })], tt }));
    expect(html).not.toContain("wb-band");
  });
});
