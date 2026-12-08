// 言語の決定と翻訳。サーバー・ブラウザのどちらからも読める（React に依存しない）。
import { en, type Dict, type Key } from "./en";
import { ja } from "./ja";
import { EN_EXPAND, dynJa } from "./dyn";

export type Lang = "en" | "ja";
export const LANG_KEY = "truepeg-lang";
export const LANGS: readonly Lang[] = ["en", "ja"];
export const LANG_NAMES: Record<Lang, string> = { en: "English", ja: "日本語" };

const DICTS: Record<Lang, Partial<Dict>> = { en, ja };

/** 保存された選択（en / ja のどちらかでなければ無視）。無ければブラウザの言語が ja なら日本語、それ以外は英語。
 *  public/theme-init.js が描画の前に同じ規則で <html lang> を決める（tests/theme.test.ts で一致を確かめる） */
export function resolveLang(stored: string | null | undefined, browser: string | null | undefined): Lang {
  if (stored === "en" || stored === "ja") return stored;
  return (browser ?? "").toLowerCase().startsWith("ja") ? "ja" : "en";
}

/** 辞書を引いて {名前} を埋める。その言語に無いキーは英語を出す */
export function translate(lang: Lang, key: Key, vars?: Record<string, string | number>): string {
  const raw = DICTS[lang][key] ?? en[key];
  return vars ? raw.replace(/\{([a-zA-Z0-9]+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : raw;
}

/** API やサーバー側の関数が作る英語の固定文（チェックの項目名・理由・市場の状態など）。日本語に無い文は英語のまま出す */
export function dynamic(lang: Lang, text: string | null | undefined): string {
  if (text == null) return "";
  if (lang === "en") return EN_EXPAND[text] ?? text;
  return dynJa(text);
}

export type { Key, Dict };
