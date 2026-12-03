export const usd = (x: number | null | undefined, d = 2) =>
  x == null ? "—" : x.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: d, maximumFractionDigits: d });

export const bps = (x: number | null | undefined) =>
  x == null ? "—" : `${x >= 0 ? "+" : ""}${Math.round(x).toLocaleString("en-US")} bps`;

export const hhmm = (sec: number) => new Date(sec * 1000).toISOString().slice(11, 16);
