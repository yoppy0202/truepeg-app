import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const en = readFileSync("app/method/content-en.tsx", "utf8");
const ja = readFileSync("app/method/content-ja.tsx", "utf8");
const layout = readFileSync("app/layout.tsx", "utf8");

describe("How it works の冒頭「3 つの見誤り」（指示 31 第 2 部）", () => {
  it("英語・日本語とも、倍率・時刻のずれ・見かけの流動性の 3 枚で、最初の見出しになっている", () => {
    expect(en.indexOf("Three ways a premium can fool you")).toBeLessThan(en.indexOf("<h2>Which tokens</h2>"));
    expect(ja.indexOf("よくある 3 つの見誤り")).toBeLessThan(ja.indexOf("<h2>対象のトークン</h2>"));
    for (const src of [en, ja]) expect((src.match(/className="fool-card"/g) ?? []).length).toBe(3);
  });
  it("順番は 時刻のずれ → 見かけの流動性 → 倍率（指示 33b）。倍率の末尾に「出発点」の一文", () => {
    const order = (src: string, a: string, b: string, c: string) => [a, b, c].map((s) => src.indexOf(s));
    const e = order(en, "<h3>1. The time lag</h3>", "<h3>2. The apparent liquidity</h3>", "<h3>3. The multiplier</h3>");
    const j = order(ja, "<h3>1. 時刻のずれ</h3>", "<h3>2. 見かけの流動性</h3>", "<h3>3. 倍率</h3>");
    for (const o of [e, j]) expect(o[0] > -1 && o[0] < o[1] && o[1] < o[2]).toBe(true);
    expect(en).toContain("Correcting for the multiplier is necessary, but it is the easy part.");
    expect(ja).toContain("倍率の補正は必要ですが、ここまでは出発点です。");
    const readme = readFileSync("README.md", "utf8");
    expect(readme.indexOf("1. **The time lag.**")).toBeLessThan(readme.indexOf("2. **The apparent liquidity.**"));
    expect(readme.indexOf("2. **The apparent liquidity.**")).toBeLessThan(readme.indexOf("3. **The multiplier.**"));
    expect(readme).toContain("**Is that premium real?** Most trackers show you the gap");
    expect(readme).toContain("**What TruePeg will not do.**");
    expect(readme).not.toContain("Is this tokenized stock priced right?");
  });
  it("実例は日付つきで、STRCx 約 11%・TSLAx $1.9M と約 $25k", () => {
    for (const src of [en, ja]) {
      expect(src).toContain("STRCx");
      expect(src).toContain("10.9%");
      expect(src).toContain("$1.9M");
      expect(src).toContain("$25k");
      expect(src).toContain("2026-12-09");
    }
  });
  it("ほかの製品・出品の名前は書かない", () => {
    for (const src of [en, ja, layout]) expect(src).not.toMatch(/Jito|Kamino|Backed|Ondo|Dinari|Robinhood Stock|Remora/i);
  });
  it("日本語は「数字 + 空白 + 分・時間・回・件」を作らない", () => {
    expect(ja).not.toMatch(/[0-9] (分|時間|回|件)/);
  });
});

describe("OGP（指示 31 第 2 部）", () => {
  it("説明文は新しい 1 文（指示 34）", () => {
    expect(layout).toContain("Is that premium real? TruePeg compares tokenized stocks on Solana with 24/7 futures at the same moment, and calls a premium or discount only after it has lasted 10 minutes.");
  });
  it("public/og.png は 1200×630 の静的な画像で、layout の metadata から相対パスで参照する（外部の画像は使わない）", () => {
    const png = readFileSync("public/og.png");
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    expect(layout).toContain('url: "/og.png"');
    expect(layout).toContain("summary_large_image");
    expect(layout).not.toMatch(/images:[^\n]*https?:/);
  });
});
