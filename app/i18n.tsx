"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { LANG_KEY, dynamic, translate, type Key, type Lang } from "@/lib/i18n";
import { THEME_KEY, resolveTheme, type ThemeChoice } from "@/lib/theme";

type Ctx = {
  lang: Lang;
  setLang: (l: Lang) => void;
  theme: ThemeChoice;
  setTheme: (t: ThemeChoice) => void;
};
const C = createContext<Ctx>({ lang: "en", setLang: () => undefined, theme: "auto", setTheme: () => undefined });

/** 言語とテーマの状態。初期の見た目は public/theme-init.js が <html> に入れた値から読む（保存は localStorage。読めない・書けなくても落ちない） */
export function Prefs({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");
  const [theme, setThemeState] = useState<ThemeChoice>("auto");
  useEffect(() => {
    const d = document.documentElement;
    setLangState(d.lang === "ja" ? "ja" : "en");
    setThemeState(resolveTheme(d.getAttribute("data-theme")));
  }, []);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    document.documentElement.lang = l;
    try {
      localStorage.setItem(LANG_KEY, l);
    } catch {
      /* 保存できなくても、この画面では切り替わる */
    }
  }, []);
  const setTheme = useCallback((t: ThemeChoice) => {
    setThemeState(t);
    document.documentElement.setAttribute("data-theme", t);
    try {
      localStorage.setItem(THEME_KEY, t);
    } catch {
      /* 同上 */
    }
  }, []);
  const v = useMemo(() => ({ lang, setLang, theme, setTheme }), [lang, setLang, theme, setTheme]);
  return <C.Provider value={v}>{children}</C.Provider>;
}

export const usePrefs = () => useContext(C);

/** t("key", {名前: 値}) と、サーバー由来の英文を訳す d("text") */
export function useT() {
  const { lang } = useContext(C);
  return useMemo(() => {
    const t = (key: Key, vars?: Record<string, string | number>) => translate(lang, key, vars);
    const d = (text: string | null | undefined) => dynamic(lang, text);
    return { t, d, lang };
  }, [lang]);
}
