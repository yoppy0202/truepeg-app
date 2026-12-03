export const usd = (x: number | null | undefined, d = 2) =>
  x == null ? "—" : x.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: d, maximumFractionDigits: d });

export const bps = (x: number | null | undefined) =>
  x == null ? "—" : `${x >= 0 ? "+" : ""}${Math.round(x).toLocaleString("en-US")} bps`;

export const hhmm = (sec: number) => new Date(sec * 1000).toISOString().slice(11, 16);

/** 古さ（秒）→ "9m 40s" */
export const ageLabel = (sec: number | null | undefined) =>
  sec == null ? "—" : sec < 60 ? `${Math.round(sec)}s` : `${Math.floor(sec / 60)}m ${String(Math.round(sec % 60)).padStart(2, "0")}s`;

const BUCKET = { "5m": "within 5 min", "15m": "within 15 min", "30m": "within 30 min", "1h": "within 1 hour", over1h: "over 1 hour ago" } as const;
/** プールの最後の約定の区間 → 表示 */
export const lastTradeLabel = (b: keyof typeof BUCKET | null | undefined) => (b ? BUCKET[b] : "unknown");
