import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CopyAddress, PoolLink } from "@/app/poolLink";
import { parseFlowPools } from "@/lib/flow";
import { dexName, displayPoolName, geckoPoolUrl, shortAddr } from "@/lib/poolLinks";

const POOL = "49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6";
const MINT = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";

describe("プールへのリンク（確認用: GeckoTerminal。売買の画面へは付けない）", () => {
  it("URL の形: https://www.geckoterminal.com/solana/pools/<アドレス>", () => {
    expect(geckoPoolUrl(POOL)).toBe(`https://www.geckoterminal.com/solana/pools/${POOL}`);
  });
  it("アドレスの形が外れるものはリンクにしない（注入・空・短すぎ）", () => {
    for (const bad of ["", null, undefined, "abc", `${POOL}/../x`, `${POOL}?a=1`, "javascript:alert(1)", "<script>", POOL + "0"]) expect(geckoPoolUrl(bad as never)).toBeNull();
  });
  it("リンクは新しいタブ・rel=noopener noreferrer・title・↗ の印", () => {
    const html = renderToStaticMarkup(createElement(PoolLink, { address: POOL, children: "SPY / USDC" }));
    expect(html).toContain(`href="https://www.geckoterminal.com/solana/pools/${POOL}"`);
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('title="View this pool on GeckoTerminal"');
    expect(html).toContain("<svg");
    expect(html).toContain("aria-hidden=\"true\"");
    expect(html).not.toContain("↗");
    expect(html).toContain("SPY / USDC");
  });
  it("アドレスが不正なら、リンクにせず文字だけ出す", () => {
    const html = renderToStaticMarkup(createElement(PoolLink, { address: "bad address", children: "X" }));
    expect(html).not.toContain("<a ");
    expect(html).toContain("X");
  });
  it("アドレスは先頭 4…末尾 4 とコピーのボタン（全体は title）", () => {
    expect(shortAddr(POOL)).toBe("49iM…yyw6");
    const html = renderToStaticMarkup(createElement(CopyAddress, { address: POOL }));
    expect(html).toContain("49iM…yyw6");
    expect(html).toContain(`title="${POOL}"`);
    expect(html).toContain("<button");
  });
});

describe("名前の置き換え・DEX の表示名", () => {
  it("[invalid] や空の名前は「(unnamed token) · ミントの先頭 4…末尾 4」", () => {
    expect(displayPoolName("[invalid] / TSLAx", MINT)).toBe("(unnamed token) · Xsc9…9qEh / TSLAx");
    expect(displayPoolName("[INVALID] / TSLAx", MINT)).toBe("(unnamed token) · Xsc9…9qEh / TSLAx");
    expect(displayPoolName(" / TSLAx", MINT)).toBe("(unnamed token) · Xsc9…9qEh / TSLAx");
    expect(displayPoolName("", MINT)).toBe("(unnamed token) · Xsc9…9qEh");
    expect(displayPoolName("[invalid] / TSLAx", null)).toBe("(unnamed token) / TSLAx");
  });
  it("普通の名前はそのまま", () => {
    expect(displayPoolName("COOKED / NVDAx", MINT)).toBe("COOKED / NVDAx");
    expect(displayPoolName("BRK.Bx / USDC", MINT)).toBe("BRK.Bx / USDC");
  });
  it("megafilter の応答からミント（base_token）を読む", () => {
    const [p] = parseFlowPools([{ attributes: { address: POOL, name: "[invalid] / TSLAx" }, relationships: { base_token: { data: { id: `solana_${MINT}` } }, quote_token: { data: { id: "solana_Q" } } } }]);
    expect(p.baseMint).toBe(MINT);
    expect(displayPoolName(p.name, p.baseMint ?? null)).toContain("Xsc9…9qEh");
  });
  it("DEX 名: 表示名に。分からないものは id のまま", () => {
    expect(dexName("pump-fun")).toBe("Pump.fun");
    expect(dexName("raydium-clmm")).toBe("Raydium CLMM");
    expect(dexName("orca")).toBe("Orca");
    expect(dexName("meteora")).toBe("Meteora");
    expect(dexName("stonkfun")).toBe("stonkfun");
    expect(dexName(null)).toBe("—");
  });
});
