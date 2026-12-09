export const usd = (x: number | null | undefined, d = 2) =>
  x == null ? "—" : x.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: d, maximumFractionDigits: d });

/** 短い金額（$1.89M・$311k・$900）。表の小さなセル用 */
export const usdCompact = (x: number | null | undefined) => {
  if (x == null || !Number.isFinite(x)) return "—";
  if (x >= 1e6) return `$${(x / 1e6).toFixed(2)}M`;
  if (x >= 1e4) return `$${Math.round(x / 1e3)}k`;
  if (x >= 1e3) return `$${(x / 1e3).toFixed(1)}k`;
  return `$${Math.round(x)}`;
};

/** 符号つきの % 表示（小数 2 桁、マイナスは U+2212）。入力は内部の単位（1/100 %）。丸めて 0 になるときは符号を付けない */
export const pct = (internal: number | null | undefined) => {
  if (internal == null || !Number.isFinite(internal)) return "—";
  const abs = Math.abs(internal / 100);
  const s = abs.toFixed(2);
  if (Number(s) === 0) return "0.00%";
  return `${internal > 0 ? "+" : "−"}${abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
};

/** 符号なしの % 表示（0.13%） */
export const pctAbs = (internal: number | null | undefined) =>
  internal == null || !Number.isFinite(internal) ? "—" : `${Math.abs(internal / 100).toFixed(2)}%`;

/** 誤差幅の表示（± 0.13%） */
export const pctRange = (internal: number | null | undefined) => (internal == null || !Number.isFinite(internal) ? "± ?" : `± ${pctAbs(internal)}`);

export const hhmm = (sec: number) => new Date(sec * 1000).toISOString().slice(11, 16);

/** 古さ（秒）→ "9m 40s" */
export const ageLabel = (sec: number | null | undefined) =>
  sec == null ? "—" : sec < 60 ? `${Math.round(sec)}s` : `${Math.floor(sec / 60)}m ${String(Math.round(sec % 60)).padStart(2, "0")}s`;

const BUCKET = { "5m": "within 5 min", "15m": "within 15 min", "30m": "within 30 min", "1h": "within 1 hour", over1h: "over 1 hour ago" } as const;
/** プールの最後の約定の区間 → 表示 */
export const lastTradeLabel = (b: keyof typeof BUCKET | null | undefined) => (b ? BUCKET[b] : "unknown");

/** 残り分 → "7h 43m" / "2d 3h" / "12m" */
export const durationLabel = (min: number) => {
  const m = Math.max(0, Math.round(min));
  if (m >= 1440) return `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`;
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return `${m}m`;
};

/** 経過時間: 1 時間未満は分、48 時間未満は時間、それ以上は日（「3h ago」「2d ago」）。時刻が無ければ「—」 */
export const agoText = (sec: number | null, now: number): string => {
  if (sec === null) return "—";
  const m = Math.max(0, Math.round((now - sec) / 60));
  if (m < 60) return `${m}m ago`;
  if (m < 48 * 60) return `${Math.floor(m / 60)}h ago`;
  return `${Math.floor(m / 1440)}d ago`;
};
