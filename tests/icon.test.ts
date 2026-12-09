import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ICON_HOSTS, initialOf, safeIconUrl } from "@/lib/icon";

describe("アイコンの URL（新しい外部の呼び出しは足さない）", () => {
  it("許可した配信元の https だけ通す", () => {
    expect(safeIconUrl("https://coin-images.coingecko.com/coins/images/66918/large/x.png")).toBe("https://coin-images.coingecko.com/coins/images/66918/large/x.png");
    expect(safeIconUrl("http://coin-images.coingecko.com/a.png")).toBeUndefined();
    expect(safeIconUrl("https://evil.example.com/a.png")).toBeUndefined();
    expect(safeIconUrl("https://coin-images.coingecko.com.evil.example.com/a.png")).toBeUndefined();
    expect(safeIconUrl("javascript:alert(1)")).toBeUndefined();
    expect(safeIconUrl(undefined)).toBeUndefined();
    expect(safeIconUrl(42)).toBeUndefined();
  });
  it("「画像なし」の既定画像（missing）は捨てて、頭文字の丸にする", () => {
    expect(safeIconUrl("https://coin-images.coingecko.com/missing_large.png")).toBeUndefined();
  });
  it("頭文字", () => {
    expect(initialOf("TSLAx")).toBe("T");
    expect(initialOf("")).toBe("?");
  });
  it("CSP の img-src は、許可した配信元だけを足している（lib/icon.ts と next.config.mjs が同じ）", () => {
    const cfg = readFileSync("next.config.mjs", "utf8");
    const img = /"img-src ([^"]*)"/.exec(cfg)?.[1] ?? "";
    const hosts = img.split(" ").filter((s) => s.startsWith("https://")).map((s) => s.replace("https://", ""));
    expect(hosts).toEqual([...ICON_HOSTS]);
    expect(img).not.toContain("*");
  });
});
