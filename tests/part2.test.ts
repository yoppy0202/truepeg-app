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
  it("public/og.png は 1200×630 の静的な画像で、layout の metadata から相対パスで参照する（外部の画像は使わない）", () => {
    const png = readFileSync("public/og.png");
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    expect(layout).toContain('url: "/og.png"');
    expect(layout).toContain("summary_large_image");
    expect(layout).not.toMatch(/images:[^\n]*https?:/);
  });
});
