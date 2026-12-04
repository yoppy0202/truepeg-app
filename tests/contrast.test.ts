import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// globals.css の変数から、文字と地の組み合わせのコントラスト比（WCAG 2.x）を計算する。4.5:1 以上（通常の文字。12px の灰色の文字も含む）
const css = readFileSync("app/globals.css", "utf8");

function vars(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]] = m[2].toLowerCase();
  return out;
}
const blockAfter = (head: string) => {
  const i = css.indexOf(head);
  if (i < 0) throw new Error(head);
  return css.slice(i, css.indexOf("}", i));
};

const light = vars(blockAfter(":root {"));
const dark = vars(blockAfter(':root[data-theme="dark"] {'));
const autoDark = vars(blockAfter(':root:not([data-theme="light"]):not([data-theme="dark"]) {'));

const lin = (c: number) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
};
export const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const TEXT_ON: [string, string][] = [
  ["fg", "bg"], ["fg", "card"], ["fg", "surface"],
  ["muted", "bg"], ["muted", "card"], ["muted", "surface"],
  ["accent", "bg"], ["accent", "card"], ["accent", "surface"],
  ["ok", "bg"], ["ok", "card"], ["warn", "bg"], ["warn", "card"], ["warn", "surface"],
  ["bad", "bg"], ["bad", "card"], ["disc", "bg"], ["disc", "card"],
  ["on-accent", "accent"], ["bg", "fg"],
];

describe("コントラスト比 4.5:1 以上（Light / Dark）", () => {
  for (const [name, t] of [["light", light], ["dark", dark]] as const) {
    for (const [f, b] of TEXT_ON) {
      it(`${name}: --${f} on --${b}`, () => {
        expect(ratio(t[f], t[b]), `${t[f]} on ${t[b]}`).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
  it("auto（prefers-color-scheme: dark）の値は dark と同じ", () => {
    for (const k of Object.keys(dark)) expect(autoDark[k], k).toBe(dark[k]);
  });
  it("指示 16 の表の色になっている", () => {
    expect(light).toMatchObject({ bg: "#ffffff", card: "#ffffff", surface: "#f5f7f9", line: "#e3e7ee", fg: "#0f172a", muted: "#566074", accent: "#17804d", warn: "#a85a00", bad: "#b4234a", band: "#cfe9db", disc: "#1d4ed8" });
    expect(dark).toMatchObject({ bg: "#0e1116", card: "#141922", surface: "#171c26", line: "#2a3140", fg: "#e8ecf3", muted: "#9aa5b8", accent: "#5fd39a", warn: "#f0b24a", bad: "#ff8fa3", band: "#1f4a37", disc: "#7aa8ff" });
  });
});
