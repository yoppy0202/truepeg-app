// テーマ（Light / Dark / Auto）の決定。<html data-theme> に入れる値と、今の見た目（明暗）を返す。
// public/theme-init.js が描画の前に同じ規則で data-theme を決める（tests/theme.test.ts で一致を確かめる）。
export type ThemeChoice = "light" | "dark" | "auto";
export const THEME_KEY = "truepeg-theme";
export const THEMES: readonly ThemeChoice[] = ["light", "dark", "auto"];

/** 保存された値（light / dark / auto 以外は無視して auto） */
export function resolveTheme(stored: string | null | undefined): ThemeChoice {
  return stored === "light" || stored === "dark" || stored === "auto" ? stored : "auto";
}

/** 実際に使う明暗。auto は OS の設定（prefers-color-scheme: dark）に従う */
export function effectiveTheme(choice: ThemeChoice, prefersDark: boolean): "light" | "dark" {
  return choice === "auto" ? (prefersDark ? "dark" : "light") : choice;
}
