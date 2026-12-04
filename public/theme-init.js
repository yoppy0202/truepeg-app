/* 描画の前に data-theme と lang を決める（明→暗のちらつきを防ぐ）。外部ファイルなので CSP の script-src 'self' で足りる。
   規則は lib/theme.ts の resolveTheme と lib/i18n の resolveLang と同じ（tests/theme.test.ts で一致を確かめる）。 */
(function () {
  var d = document.documentElement;
  var theme = "auto";
  var lang = null;
  try {
    var t = localStorage.getItem("truepeg-theme");
    if (t === "light" || t === "dark" || t === "auto") theme = t;
    var l = localStorage.getItem("truepeg-lang");
    if (l === "en" || l === "ja") lang = l;
  } catch (e) {
    /* 読めない環境では既定のまま */
  }
  if (!lang) lang = String(navigator.language || "").toLowerCase().indexOf("ja") === 0 ? "ja" : "en";
  d.setAttribute("data-theme", theme);
  d.setAttribute("lang", lang);
})();
