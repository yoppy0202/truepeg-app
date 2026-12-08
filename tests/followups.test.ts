import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { VerdictChip } from "@/app/chip";
import { WithinBand } from "@/app/withinBand";
import { ExtIcon } from "@/app/poolLink";
import { isChecking, liquidityProgress, summarizeChecking } from "@/lib/boardView";
import { dynamic } from "@/lib/i18n";
import type { BoardRow } from "@/lib/types";

type Over = Partial<BoardRow> & { liquidityState?: BoardRow["liquidityState"] };
const row = (o: Over): BoardRow =>
  ({ ticker: "T", verdict: "outside band", deviationBps: -118, liquidityState: "onchain", quote: null, ...o }) as unknown as BoardRow;
const pending = { state: "pending", sellPerShare: null, buyPerShare: null, midPerShare: null, midDeviationBps: null } as const;

describe("指示 17-1: 流動性の確認中は結論を書かない", () => {
  it("1 行でも verifying があれば verifying = true。N of M so far は読み終えた行の数", () => {
    const rows = [row({ liquidityState: "verifying" }), row({ liquidityState: "verifying" }), row({ liquidityState: "onchain" }), row({ liquidityState: "empty" })];
    expect(liquidityProgress(rows)).toEqual({ verifying: true, done: 2, total: 4, verified: 1, empty: 1 });
  });
  it("全行 verifying（起動直後）: 0 of 35 so far", () => {
    const rows = Array.from({ length: 35 }, () => row({ liquidityState: "verifying" }));
    const p = liquidityProgress(rows);
    expect(p.verifying).toBe(true);
    expect(p.done).toBe(0);
    expect(p.total).toBe(35);
  });
  it("全部読み終えたら verifying = false（今の表示: N of M と空のプールの数）", () => {
    const rows = [row({ liquidityState: "onchain" }), row({ liquidityState: "unverified" }), row({ liquidityState: "empty" })];
    expect(liquidityProgress(rows)).toMatchObject({ verifying: false, verified: 1, empty: 1, done: 3 });
  });
  it("日本語・英語の文言", async () => {
    const { translate } = await import("@/lib/i18n");
    expect(translate("en", "board.card.liq.verifying", { n: 3, m: 35 })).toBe("Verifying… (3 of 35 so far)");
    expect(translate("en", "board.card.liq.reading")).toBe("Reading pool token accounts on Solana");
    expect(translate("ja", "board.card.liq.verifying", { n: 3, m: 35 })).toContain("35 件中 3 件");
  });
});

describe("指示 17-2: 見積もりの確認中は Premium / Discount を強く出さない", () => {
  it("pending の行は Premium / Discount に数えず、checking に数える（All の total には含む）", () => {
    const rows = [
      row({ deviationBps: -118, quote: pending as never }),
      row({ deviationBps: 150, quote: pending as never }),
      row({ deviationBps: -118, quote: { ...pending, state: "confirmed" } as never }),
      row({ verdict: "in band", deviationBps: 5 }),
      row({ verdict: "not comparable", deviationBps: null }),
    ];
    expect(rows.map(isChecking)).toEqual([true, true, false, false, false]);
    expect(summarizeChecking(rows)).toEqual({ total: 5, premium: 0, discount: 1, watching: 0, inLine: 1, differ: 0, notComparable: 1, checking: 2 });
  });
  it("確認が終わった行（confirmed・in-line・unconfirmed）は今までどおり数える", () => {
    const rows = [row({ quote: { ...pending, state: "unconfirmed" } as never }), row({ deviationBps: 90, quote: { ...pending, state: "confirmed" } as never })];
    expect(summarizeChecking(rows)).toMatchObject({ discount: 1, premium: 1, checking: 0 });
  });
  it("チップ: 確認中は中立の Checking quote…（印は ⋯、割高・割安の色クラスを持たない）", () => {
    const html = renderToStaticMarkup(createElement(VerdictChip, { label: "Discount", checking: true }));
    expect(html).toContain("chip checking");
    expect(html).toContain('data-mark="⋯"');
    expect(html).toContain("Checking quote…");
    expect(html).not.toContain("discount");
    expect(html).not.toContain(">Discount<");
    const done = renderToStaticMarkup(createElement(VerdictChip, { label: "Discount" }));
    expect(done).toContain("chip discount");
  });
  it("Within band の点: 確認中は中抜き（hollow）", () => {
    const a = renderToStaticMarkup(createElement(WithinBand, { deviationBps: -118, bandBps: 100, label: "x", labelNone: "n", hollow: true }));
    expect(a).toContain('class="dot hollow"');
    const b = renderToStaticMarkup(createElement(WithinBand, { deviationBps: -118, bandBps: 100, label: "x", labelNone: "n" }));
    expect(b).toContain('class="dot"');
  });
});

describe("指示 17-3: 外部リンクの印は SVG（鉛筆に見えない）", () => {
  it("インライン SVG・aria-hidden・currentColor", () => {
    const html = renderToStaticMarkup(createElement(ExtIcon));
    expect(html).toContain("<svg");
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('stroke="currentColor"');
    expect(html).not.toContain("↗");
  });
});

describe("指示 17-4: サーバーが作る文の日本語", () => {
  const cases: [string, string][] = [
    ["Reference prices are temporarily unavailable. Pool data is shown without a verdict.", "参照価格"],
    ["Reference prices are incomplete right now. Tokens without enough futures markets show Not comparable.", "比較不可"],
    ["reference prices are failing to refresh; showing the last snapshot as of 12:41 UTC", "12:41 UTC"],
    ["Solana RPC is unreachable (timeout): liquidity is shown as displayed and marked unverified", "timeout"],
    ["Solana RPC is unreachable (x): multipliers are unavailable, so per-share prices and verdicts cannot be shown", "倍率"],
    ["no pool found on CoinGecko", "プール"],
    ["no USD pool", "USD"],
    ["largest USD pool has under $10k liquidity", "$10k"],
    ["unknown token", "不明"],
    ["invalid address", "アドレス"],
    ["STRCx is not tracked on TruePeg.", "STRCx"],
    ["That ticker is not tracked on TruePeg.", "そのティッカー"],
    ["The data source is unavailable right now. Try again in a minute.", "データの取得元"],
    ["Too many requests. Try again in 12 seconds.", "12 秒"],
    ["busy, try again later", "混み合って"],
  ];
  for (const [en, want] of cases) {
    it(en.slice(0, 50), () => {
      const ja = dynamic("ja", en);
      expect(ja).not.toBe(en);
      expect(ja).toContain(want);
    });
  }
});
