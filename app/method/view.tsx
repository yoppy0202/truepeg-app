"use client";

import { useT } from "@/app/i18n";
import { MethodEn } from "./content-en";
import { MethodJa } from "./content-ja";

export function MethodView() {
  const { t, lang } = useT();
  return (
    <main className="method">
      <h1>{t("me.title")}</h1>
      <p className="lead">{t("me.sub")}</p>
      {lang === "ja" ? <MethodJa /> : <MethodEn />}
    </main>
  );
}
