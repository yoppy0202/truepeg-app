import { describe, expect, it } from "vitest";
import { durationText } from "@/lib/episodeText";
import { en } from "@/lib/i18n/en";
import { ja } from "@/lib/i18n/ja";
import { endLayout, scaleLayout, textWidth12 } from "@/lib/readable";

const trEn = (k: keyof typeof en, v: Record<string, string | number> = {}) => en[k].replace(/\{(\w+)\}/g, (_, n) => String(v[n]));
const trJa = (k: keyof typeof ja, v: Record<string, string | number> = {}) => ja[k].replace(/\{(\w+)\}/g, (_, n) => String(v[n]));

describe("グラフの右端のラベル（指示 31b-1）", () => {
  const texts = ["買い +10.00%", "売り −0.65%"];
  it("いちばん長いラベルが入る余白を取る（ラベルの幅 + 8px + 余裕）", () => {
    const l = endLayout(texts, 800);
    expect(l.inside).toBe(true);
    expect(l.padR).toBeGreaterThanOrEqual(Math.ceil(textWidth12("買い +10.00%")) + 8);
    expect(endLayout(["Buy +10.00%", "Sell −10.00%"], 800).padR).toBeGreaterThanOrEqual(Math.ceil(textWidth12("Sell −10.00%")) + 8);
  });
  it("図が狭い（375px 級）ときは図の外の 1 行に出し、右の余白は最小", () => {
    expect(endLayout(texts, 330)).toEqual({ inside: false, padR: 14 });
    expect(endLayout([], 800).inside).toBe(false);
  });
  it("最新の 1 行は「最新: 売り … / 買い …」", () => {
    expect(trJa("chart.end.latest", { v: "売り −0.65% / 買い −0.42%" })).toBe("最新: 売り −0.65% / 買い −0.42%");
    expect(trEn("chart.end.latest", { v: "Sell −0.65% / Buy −0.42%" })).toBe("Latest: Sell −0.65% / Buy −0.42%");
  });
});

describe("目盛り図のラベル（指示 31b-2）", () => {
  const gapOk = (left: number[], w: number[]) => {
    const o = left.map((_, i) => i).sort((a, b) => left[a] - left[b]);
    for (let k = 1; k < o.length; k++) if (left[o[k]] - (left[o[k - 1]] + w[o[k - 1]]) < 4) return false;
    return true;
  };
  it("近い 2 つ（参照の同じ側）は 2 段。売りが上段・買いが下段", () => {
    const items = [{ x: 140, w: 80 }, { x: 160, w: 80 }]; // 売り −0.65% / 買い −0.42% が近い
    const r = scaleLayout(items, 300, 600);
    expect(r.row).toEqual([0, 1]);
    for (const [i, it] of items.entries()) expect(r.left[i] + it.w <= 300 - 6 || r.left[i] >= 306).toBe(true);
  });
  it("離れていれば 1 段のまま、4px 以上離れる", () => {
    const items = [{ x: 100, w: 80 }, { x: 420, w: 80 }];
    const r = scaleLayout(items, 300, 600);
    expect(r.row).toEqual([0, 0]);
    expect(gapOk(r.left, items.map((i) => i.w))).toBe(true);
  });
  it("1 つだけなら 1 段", () => {
    expect(scaleLayout([{ x: 100, w: 80 }], 300, 600).row).toEqual([0]);
  });
});

describe("Watching の「0分」（指示 31b-4）", () => {
  it("1 分未満は「1分未満」「<1 min」。1 分以上は従来どおり", () => {
    expect(durationText(trJa as never, 30)).toBe("1分未満");
    expect(durationText(trEn as never, 0)).toBe("<1 min");
    expect(durationText(trJa as never, 300)).toBe("5分");
    expect(durationText(trEn as never, 3900)).toBe("1h 5m");
  });
});
