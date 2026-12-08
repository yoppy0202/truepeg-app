import { SPARK_SEC, type SparkPoint } from "@/lib/episodes";

const W = 132;
const H = 16;
const r1 = (v: number) => Math.round(v * 10) / 10;

/** 一覧のスパークライン（直近 2 時間）。幅 132px・帯（信頼幅）と線（プール価格の差）だけ。値の表示は無い（詳細ページへ）。aria-hidden */
export function Spark({ points }: { points: SparkPoint[] | undefined }) {
  const real = (points ?? []).filter((p): p is [number, number, number | null] => p[1] !== null);
  if (!points || real.length < 2) return null;
  const end = points[points.length - 1][0];
  let m = 50;
  for (const p of points) {
    if (p[1] !== null) m = Math.max(m, Math.abs(p[1]));
    if (p[2] !== null) m = Math.max(m, p[2]);
  }
  const R = m * 1.1;
  const x = (t: number) => r1(W - ((end - t) / SPARK_SEC) * W);
  const y = (v: number) => r1(H / 2 - (v / R) * (H / 2));
  const withBand = points.filter((p) => p[1] !== null && p[2] !== null) as [number, number, number][];
  const band = withBand.length >= 2 ? "M" + withBand.map((p) => `${x(p[0])} ${y(p[2])}`).join(" L") + " L" + [...withBand].reverse().map((p) => `${x(p[0])} ${y(-p[2])}`).join(" L") + " Z" : "";
  const line = "M" + real.map((p) => `${x(p[0])} ${y(p[1])}`).join(" L");
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true" focusable="false">
      <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="var(--line)" strokeWidth="1" />
      {band && <path d={band} fill="var(--ok)" opacity="0.25" />}
      <path d={line} fill="none" stroke="var(--fg)" strokeWidth="1.25" strokeLinejoin="round" />
    </svg>
  );
}
