import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { TokenCell } from "@/app/tokenCell";
import { en } from "@/lib/i18n/en";
import { ja } from "@/lib/i18n/ja";
import { LANG_KEY, dynamic, resolveLang, translate } from "@/lib/i18n";
import { GLOSSARY, GLOSSARY_JA, termLabel, tip } from "@/lib/glossary";
import { THEME_KEY, effectiveTheme, resolveTheme } from "@/lib/theme";
import { bandPosition } from "@/lib/withinBand";

describe("テーマの決定", () => {
  it("保存あり: light / dark / auto はそのまま", () => {
    expect(resolveTheme("light")).toBe("light");
    expect(resolveTheme("dark")).toBe("dark");
    expect(resolveTheme("auto")).toBe("auto");
  });
  it("保存なし・壊れた値は auto（初回は auto）", () => {
    expect(resolveTheme(null)).toBe("auto");
    expect(resolveTheme(undefined)).toBe("auto");
    expect(resolveTheme("")).toBe("auto");
    expect(resolveTheme("midnight")).toBe("auto");
  });
  it("auto は OS の設定（prefers-color-scheme）に従い、light / dark はそれを無視する", () => {
    expect(effectiveTheme("auto", true)).toBe("dark");
    expect(effectiveTheme("auto", false)).toBe("light");
    expect(effectiveTheme("light", true)).toBe("light");
    expect(effectiveTheme("dark", false)).toBe("dark");
  });
});

describe("言語の決定", () => {
  it("保存された選択が最優先", () => {
    expect(resolveLang("ja", "en-US")).toBe("ja");
    expect(resolveLang("en", "ja-JP")).toBe("en");
  });
  it("保存なしは、ブラウザの言語が ja なら日本語、それ以外は英語", () => {
    expect(resolveLang(null, "ja")).toBe("ja");
    expect(resolveLang(null, "ja-JP")).toBe("ja");
    expect(resolveLang(null, "en-GB")).toBe("en");
    expect(resolveLang(null, "fr")).toBe("en");
    expect(resolveLang(null, undefined)).toBe("en");
  });
  it("壊れた保存値は無視してブラウザの言語に従う", () => {
    expect(resolveLang("de", "ja-JP")).toBe("ja");
    expect(resolveLang("de", "en")).toBe("en");
  });
});

/** public/theme-init.js（描画の前に走る小さなスクリプト）を、偽の localStorage・navigator で実行して data-theme と lang を取り出す */
function runInit(store: Record<string, string> | "throws", browserLang: string) {
  const attrs: Record<string, string> = {};
  const document = { documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) } };
  const localStorage = {
    getItem: (k: string) => {
      if (store === "throws") throw new Error("denied");
      return store[k] ?? null;
    },
  };
  vm.runInNewContext(readFileSync("public/theme-init.js", "utf8"), { document, localStorage, navigator: { language: browserLang } });
  return attrs;
}

describe("描画前のスクリプト（ちらつき防止）は、lib の決定と同じ結果になる", () => {
  const cases: [Record<string, string> | "throws", string][] = [
    [{}, "en-US"],
    [{}, "ja-JP"],
    [{ [THEME_KEY]: "dark", [LANG_KEY]: "ja" }, "en-US"],
    [{ [THEME_KEY]: "light", [LANG_KEY]: "en" }, "ja-JP"],
    [{ [THEME_KEY]: "bogus", [LANG_KEY]: "bogus" }, "ja"],
    ["throws", "ja-JP"],
    ["throws", "en-US"],
  ];
  for (const [store, nav] of cases) {
    it(`${JSON.stringify(store)} / ${nav}`, () => {
      const a = runInit(store, nav);
      const s = store === "throws" ? {} : store;
      expect(a["data-theme"]).toBe(resolveTheme(s[THEME_KEY]));
      expect(a.lang).toBe(resolveLang(s[LANG_KEY], nav));
    });
  }
  it("localStorage が読めなくても落ちない（auto と、ブラウザの言語）", () => {
    expect(runInit("throws", "ja")).toEqual({ "data-theme": "auto", lang: "ja" });
  });
  it("外部ファイルとして配る（インラインにしない）。layout は script src で読む", () => {
    expect(readFileSync("app/layout.tsx", "utf8")).toContain('<script src="/theme-init.js" />');
    expect(readFileSync("next.config.mjs", "utf8")).toContain("script-src 'self' 'unsafe-inline'");
  });
});

describe("辞書: 英語と日本語のキーが一致する", () => {
  it("キーの集合が同じ（型でも揃えている）", () => {
    expect(Object.keys(ja).sort()).toEqual(Object.keys(en).sort());
  });
  it("日本語の値が空でない。{名前} の差し込み口が英語と同じ", () => {
    const slots = (s: string) => [...s.matchAll(/\{([a-zA-Z0-9]+)\}/g)].map((m) => m[1]).sort().join(",");
    for (const k of Object.keys(en) as (keyof typeof en)[]) {
      expect(ja[k].length, k).toBeGreaterThan(0);
      expect(slots(ja[k]), k).toBe(slots(en[k]));
    }
  });
  it("用語集: 日本語は全項目あり、数字は英語と同じ", () => {
    expect(Object.keys(GLOSSARY_JA).sort()).toEqual(GLOSSARY.map(([t]) => t).sort());
    const nums = (s: string) => (s.match(/[0-9][0-9,.]*/g) ?? []).join(" ");
    for (const [term, text] of GLOSSARY) {
      // 数字が文に含まれる用語だけ比べる（日本語では「1 株」「5 分」などの数え方が入るので、含まれる数字の集合で見る）
      const jaNums = new Set((GLOSSARY_JA[term][1].match(/[0-9][0-9,.]*/g) ?? []));
      for (const n of nums(text).split(" ").filter(Boolean)) expect(jaNums.has(n) || n.length <= 1, `${term}: ${n}`).toBe(true);
    }
  });
  it("translate: {名前} を埋める。無いキーは英語を出す", () => {
    expect(translate("en", "board.card.liq.v", { n: 31, m: 35 })).toBe("31 of 35");
    expect(translate("ja", "board.card.liq.v", { n: 31, m: 35 })).toBe("35件中 31件");
    const fake = "no.such.key" as keyof typeof en;
    expect(translate("ja", fake)).toBeUndefined();
  });
  it("日本語の訳語は指示の表どおり", () => {
    const want: [keyof typeof en, string][] = [
      ["nav.board", "一覧"], ["nav.flow", "フロー"], ["nav.check", "取引前の確認"], ["nav.glossary", "用語集"], ["nav.method", "仕組み"],
      ["v.inline", "範囲内"], ["v.premium", "割高"], ["v.discount", "割安"], ["v.na", "比較不可"],
      ["q.checked", "見積もりで確認済み"], ["q.unconfirmed", "未確認"], ["flag.stale", "価格が古い"], ["v.differ", "プールと見積もりが不一致"],
      ["flag.thin", "流動性が低い"], ["flag.empty", "プールが空"], ["flag.unreliable", "プール価格が不確か"],
      ["board.col.ref", "参照価格"], ["board.col.perShare", "1 株あたりの価格"], ["board.col.within", "信頼幅の中の位置"], ["board.col.liq", "流動性"],
      ["board.col.mult", "倍率"], ["board.col.last", "最後の約定"], ["chk.card.impact", "価格への影響"], ["chk.ladder", "金額別の見積もり"],
      ["chk.receive", "受け取る額"], ["lvl.caution", "注意"], ["lvl.warning", "警告"], ["flow.newest", "株トークン建ての新しいプール"], ["flow.turnover", "流動性に対する出来高"],
    ];
    for (const [k, v] of want) expect(ja[k], k).toBe(v);
    expect(termLabel("Reference price", "ja")).toBe("参照価格");
    expect(tip("Multiplier", "ja")).toContain("発行元");
    expect(tip("Multiplier")).toContain("Set onchain");
  });
  it("サーバー由来の英文: 訳せるものは訳し、訳せないものは英語のまま", () => {
    expect(dynamic("ja", "Market hours")).toBe("市場の時間");
    expect(dynamic("ja", "Outside regular and extended hours · Regular session in 5h 38m")).toBe("通常取引・時間外取引の外 · 通常取引まで 5h 38m");
    expect(dynamic("ja", "Outside regular and extended hours")).toBe("通常取引・時間外取引の外");
    expect(dynamic("ja", "some sentence nobody translated")).toBe("some sentence nobody translated");
    expect(dynamic("en", "Market hours")).toBe("Market hours");
    expect(dynamic("ja", "The 40 newest pools were all created in the last 4 hours.")).toContain("40");
  });
});

describe('ticker・ミント・ワードマークは translate="no"', () => {
  it("Board の Token 列: ティッカーに translate=no（ブラウザの自動翻訳で「メタックス」にしない）", () => {
    const html = renderToStaticMarkup(createElement(TokenCell, { ticker: "METAx", name: "Meta Platforms", mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", poolAddress: "49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6" }));
    expect(html).toMatch(/<span translate="no"><a [^>]*><strong>METAx<\/strong><\/a><\/span>/);
  });
  it("ヘッダーのワードマーク・フッターの Data by CoinGecko API・Token 詳細のティッカー・フローのティッカー/DEX/プール名に付いている", () => {
    expect(readFileSync("app/nav.tsx", "utf8")).toContain('className="wordmark" translate="no"');
    expect(readFileSync("app/nav.tsx", "utf8")).toContain('<span translate="no">Data by');
    const tok = readFileSync("app/token/[ticker]/page.tsx", "utf8");
    expect(tok).toContain('<h1 translate="no">');
    expect(tok).toContain('<td translate="no">{dexName(p.dex)}</td>');
    const flow = readFileSync("app/flow/page.tsx", "utf8");
    expect(flow).toContain('translate="no"><strong>{s.symbol}</strong>');
    expect(flow).toContain('<td translate="no">{dexName(p.dex)}</td>');
  });
});

describe("Within band の位置 = 50% + (差 ÷ 信頼幅) × 25%、4〜96% に収める", () => {
  it("中央・帯の端・半分", () => {
    expect(bandPosition(0, 50)).toBe(50);
    expect(bandPosition(50, 50)).toBe(75);
    expect(bandPosition(-50, 50)).toBe(25);
    expect(bandPosition(25, 50)).toBeCloseTo(62.5, 9);
  });
  it("見本の GLDx: 差 +18bps・信頼幅 37bps → 約 62%", () => {
    expect(bandPosition(18, 37)).toBeCloseTo(50 + (18 / 37) * 25, 9);
  });
  it("帯の外は 4〜96% に収める", () => {
    expect(bandPosition(1000, 50)).toBe(96);
    expect(bandPosition(-1000, 50)).toBe(4);
    expect(bandPosition(150, 50)).toBe(96);
  });
  it("信頼幅が 0 以下・値なしは null（破線の枠だけ）", () => {
    expect(bandPosition(10, 0)).toBeNull();
    expect(bandPosition(10, -5)).toBeNull();
    expect(bandPosition(null, 50)).toBeNull();
    expect(bandPosition(10, null)).toBeNull();
    expect(bandPosition(Number.NaN, 50)).toBeNull();
  });
});

describe("日本語側のしきい値は params と同じ値（英語側と同じ式で出している）", () => {
  const ja2 = readFileSync("app/method/content-ja.tsx", "utf8");
  it("params の定数を import して使っている（数字を直書きしない）", () => {
    for (const s of ["pctAbs(MIN_BAND_BPS)", "THRESHOLDS.liquidityOk", "THRESHOLDS.liquidityCaution", "EMPTY_RATIO", "THIN_RESERVE_USD", "LAST_TRADE_MAX_MIN", "MIN_TRADES_H1", "QUOTE_CHECK_USD", "LAG_MIN_TOKENS", "QUOTE_BG_PER_MIN", "REF_TOP_N", "REF_FRESH_MIN", "UNRELIABLE_GAP", "MIN_RESERVE_USD", "THRESHOLDS.ladderPct"]) {
      expect(ja2, s).toContain(s);
    }
  });
});
