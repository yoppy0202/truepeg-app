// 指示 22: プールと見積もりの別々の証拠。判定の表 6 行・出どころの保存・文言の突き合わせ
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verdictLabel } from "@/lib/band";
import { labelOf, splitRows } from "@/lib/boardView";
import { EXCLUDE_ROUTERS, mergeSources, quoteRaw, sourceOf } from "@/lib/jupiter";
import { resetGuard } from "@/lib/limits";
import { decideByQuote } from "@/lib/quoteCheck";
import { routesThrough, sameSideCount, viaText } from "@/lib/quoteSource";
import { GLOSSARY, GLOSSARY_JA } from "@/lib/glossary";
import { en } from "@/lib/i18n/en";
import { ja } from "@/lib/i18n/ja";
import type { BoardRow } from "@/lib/types";

const REF = 100;
const BAND = 30;

describe("判定の表の 6 行（指示 22）", () => {
  it("1: プールが範囲内 → In line（見積もりは取らない）", () => {
    expect(verdictLabel("in band", 5)).toBe("In line");
  });
  it("2: 経路の Buy が参照 ×（1 − 幅）より安い → confirmed（Discount）、Sell が参照 ×（1 + 幅）より高い → confirmed（Premium）（指示 26）", () => {
    const q = decideByQuote(BAND, REF, 97.4, 97.6);
    expect(q.state).toBe("confirmed");
    expect(verdictLabel("outside band", q.decidingBps as number)).toBe("Discount");
    const up = decideByQuote(BAND, REF, 104.9, 105.1);
    expect(up.state).toBe("confirmed");
    expect(verdictLabel("outside band", up.decidingBps as number)).toBe("Premium");
  });
  it("3: どちらでもない（参照が Sell と Buy の間・範囲内）→ differ", () => {
    expect(decideByQuote(BAND, REF, 99.9, 100.1).state).toBe("differ");
    expect(decideByQuote(BAND, REF, 98, 102).state).toBe("differ");
  });
  it("5: 見積もりが取れない → unconfirmed（Not comparable）", () => {
    expect(decideByQuote(BAND, REF, null, null).state).toBe("unconfirmed");
  });
  it("6: 順番待ち → pending（board.ts。quoteCheck.test.ts で確認）", () => {
    expect(verdictLabel("not comparable", null)).toBe("Not comparable");
  });
  it("12/5 13:02 の GOOGLx: プール 256.05・参照 279.07・見積もりの中央 278.22 → Pool and quote differ", () => {
    const poolDev = (256.05 / 279.07 - 1) * 1e4;
    const q = decideByQuote(60, 279.07, 278.1, 278.34);
    expect(q.state).toBe("differ");
    expect(verdictLabel("differ", poolDev)).toBe("Differ");
  });
  it("Differ の行は上の段（比較できる側）に置く。In line には数えない", () => {
    const mk = (verdict: BoardRow["verdict"]) => ({ verdict, deviationBps: -800 }) as unknown as BoardRow;
    const rows = [mk("differ"), mk("not comparable")];
    expect(labelOf(rows[0])).toBe("Differ");
    expect(splitRows(rows).comparable).toHaveLength(1);
  });
});

describe("見積もりの出どころ", () => {
  it("応答から router・各段のラベル・maker の有無を取り出す。無ければ undefined", () => {
    const s = sourceOf({ router: "metis", routePlan: [{ swapInfo: { label: "Raydium CLMM" } }, { swapInfo: { label: "Riptide" } }] });
    expect(s).toEqual({ routers: ["metis"], labels: ["Raydium CLMM", "Riptide"], maker: false });
    expect(sourceOf({ router: "jupiterz", maker: "MM1" })?.maker).toBe(true);
    expect(sourceOf({})).toBeUndefined();
    expect(sourceOf(null)).toBeUndefined();
  });
  it("Sell と Buy をまとめる（重複なし）", () => {
    const m = mergeSources({ routers: ["metis"], labels: ["A", "B"], maker: false }, { routers: ["metis"], labels: ["B", "C"], maker: false }, undefined);
    expect(m).toEqual({ routers: ["metis"], labels: ["A", "B", "C"], maker: false });
    expect(mergeSources(undefined, undefined)).toBeUndefined();
  });
  it("via の文字列。ラベルが無ければ router 名", () => {
    expect(viaText({ routers: ["metis"], labels: ["Raydium CLMM", "Riptide"], maker: false })).toBe("Raydium CLMM, Riptide");
    expect(viaText({ routers: ["metis"], labels: [], maker: false })).toBe("metis");
    expect(viaText(undefined)).toBeNull();
  });
  it("一覧のプールと同じ DEX が経路にあるか（指示 26: ラベルと dex id の対応表）。対応が分からないラベルがあるときは null（言えない）", () => {
    const src = (...labels: string[]) => ({ routers: ["metis"], labels, maker: false });
    // 写真 372 の HOODx: 経路は Manifest・Whirlpool・ZeroFi、一覧に Orca のプールがある → 通る（以前の「通りません」は誤り）
    expect(routesThrough(["raydium-clmm", "byreal", "orca", "meteora", "hadron"], src("Manifest", "Whirlpool", "ZeroFi"))).toBe(true);
    // 経路のラベルがすべて対応表にあり、一覧に同じ DEX が無い → false
    expect(routesThrough(["raydium-clmm", "byreal"], src("Whirlpool", "ZeroFi"))).toBe(false);
    // 対応が分からないラベル（Riptide）が 1 つでもあれば言わない
    expect(routesThrough(["raydium-clmm"], src("Riptide", "GoonFi V2"))).toBeNull();
    expect(routesThrough(["raydium-clmm"], src("Whirlpool", "Riptide"))).toBeNull();
    // 分からないラベルがあっても、一覧のプールと一致するものがあれば true
    expect(routesThrough(["raydium-clmm"], src("Raydium CLMM", "Riptide"))).toBe(true);
    expect(routesThrough([null], src("Whirlpool"))).toBe(false);
    expect(routesThrough(["orca"], undefined)).toBeNull();
    expect(routesThrough(["orca"], src())).toBeNull();
  });
  it("実際の応答に出たラベル（2026-12-07、36 銘柄）の対応: Whirlpool = Orca、Meteora DLMM = Meteora、Raydium CLMM、Byreal、Hadron、Manifest、PancakeSwap", () => {
    const pairs: [string, string][] = [["Whirlpool", "orca"], ["Raydium CLMM", "raydium-clmm"], ["Meteora DLMM", "meteora"], ["Byreal", "byreal"], ["Hadron", "hadron"], ["Manifest", "manifest"], ["PancakeSwap", "pancakeswap-v3-solana"]];
    for (const [label, dex] of pairs) expect(routesThrough([dex], { routers: ["metis"], labels: [label], maker: false })).toBe(true);
    for (const label of ["Riptide", "Denali", "Scorch"]) expect(routesThrough(["orca"], { routers: ["metis"], labels: [label], maker: false })).toBeNull();
  });
  it("同じ側に範囲外のプールを数える（約定の条件を通るプールだけ）", () => {
    const p = (perShare: number, tradesH1 = 20) => ({ counted: true, perShare, tradesH1, reserve: 50_000 });
    const r = sameSideCount([p(92), p(91), p(100), p(95, 2)], 100, 60, -800);
    expect(r).toEqual({ n: 2, m: 3 });
    expect(sameSideCount([p(92)], 100, 60, -800)).toBeNull();
  });
});

describe("Jupiter の要求: RFQ を除く・出どころを返す", () => {
  const f = vi.fn();
  beforeEach(() => {
    resetGuard();
    f.mockReset();
    vi.stubGlobal("fetch", f);
  });
  afterEach(() => vi.unstubAllGlobals());
  it("excludeRouters=jupiterz を付け、応答の出どころを返す（呼び出しは 1 回のまま）", async () => {
    f.mockImplementation(async () => new Response(JSON.stringify({ outAmount: "5000", router: "metis", routePlan: [{ swapInfo: { label: "Riptide" } }] }), { status: 200 }));
    const r = await quoteRaw("IN9", "OUT9", 123);
    expect(f).toHaveBeenCalledTimes(1);
    expect(String(f.mock.calls[0][0])).toContain(`excludeRouters=${EXCLUDE_ROUTERS}`);
    expect(r.source).toEqual({ routers: ["metis"], labels: ["Riptide"], maker: false });
  });
});

describe("文言（指示 22）", () => {
  const readme = readFileSync("README.md", "utf8");
  const method = readFileSync("app/method/content-en.tsx", "utf8");
  const methodJa = readFileSync("app/method/content-ja.tsx", "utf8");
  it("旧表記を使わない: 実際に取引できる価格・Executable price・Stale pool price", () => {
    for (const text of [readme, method, methodJa, JSON.stringify(en), JSON.stringify(ja), JSON.stringify(GLOSSARY), JSON.stringify(GLOSSARY_JA)]) {
      expect(text).not.toMatch(/Executable price|Stale pool price|actually tradeable|実際に取引できる|プール価格が古い/);
    }
  });
  it("判定の表（6 行）と differ の注記が README と How it works にある", () => {
    for (const text of [readme, method]) {
      expect(text).toMatch(/Pool and quote differ/);
      expect(text).toMatch(/not a guaranteed fill/i);
    }
    expect(methodJa).toContain("プールと見積もりが不一致");
    expect(methodJa).toContain("約定を保証しません");
  });
  it("見出し・呼び名・注記", () => {
    expect(en["tok.card.exec"]).toBe("Quote ($1,000)");
    expect(en["tok.card.exec.n"]).toContain("Not a guaranteed fill");
    expect(ja["tok.card.exec"]).toBe("見積もり（$1,000）");
    expect(ja["tok.card.exec.n"]).toContain("約定を保証するものではありません");
    expect(en["board.sub"]).toBe("Tokenized stocks on Solana, compared with 24/7 futures at the same moment. A premium or discount is shown only after it has lasted 10 minutes.");
    expect(ja["board.sub"]).toBe("Solana 上のトークン化株を、24時間動く先物と同じ時刻どうしで比べます。割高・割安は、10分続いたものだけを表示します。");
    expect(en["tok.routeNote"]).toBe("This quote does not route through the pools listed below.");
    expect(en["v.differ"]).toBe("Pool and quote differ");
    expect(ja["v.differ"]).toBe("プールと見積もりが不一致");
    expect(en["tok.sameSide"]).toBe("{n} of {m} active pools are outside the band on the same side.");
  });
  it("用語集に Pool and quote differ と Quote がある（日本語も）", () => {
    const terms = GLOSSARY.map(([t]) => t);
    expect(terms).toContain("Pool and quote differ");
    expect(terms).toContain("Quote");
    expect(GLOSSARY_JA["Pool and quote differ"][0]).toBe("プールと見積もりが不一致");
  });
});
