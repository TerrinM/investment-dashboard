// How numbers are written. Money comes in as $ millions.
const neg = (v) => (v < 0 ? "−" : ""), written = [0, 1, 2].map((d) => new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })), size = (v, d) => written[d].format(Math.abs(v));      // without its sign, with commas
export const usd = (v) => {
  if (v == null) return "–"; const a = Math.abs(v), s = neg(v) + "$";
  if (a >= 999500) return s + (a / 1e6).toFixed(2) + "T";
  if (a >= 999.5) return s + (a / 1000).toFixed(a >= 99950 ? 0 : 1) + "B";
  if (a >= 0.9995) return s + a.toFixed(a >= 99.95 ? 0 : 1) + "M";
  return a < 0.0005 ? "$0" : s + Math.round(a * 1000) + "K";
};
const short = (x) => +x.toFixed(2);
export const axisUsd = (v) => { const a = Math.abs(v), s = neg(v) + "$"; return a < 1e-9 ? "$0" : a >= 1e6 ? s + short(a / 1e6) + "T" : a >= 1000 ? s + short(a / 1000) + "B" : a >= 1 ? s + short(a) + "M" : s + short(a * 1000) + "K"; };
export const pct = (v, d = 0) => (v == null ? "–" : neg(+v.toFixed(d)) + size(v, d) + "%");
export const change = (v, d = 0) => (v == null ? "–" : +v.toFixed(d) === 0 ? "0%" : (v < 0 ? "−" : "+") + size(v, d) + "%");
export const dollars = (v) => (v == null ? "–" : neg(+v.toFixed(2)) + "$" + size(v, 2));
export const axisDollars = (v) => neg(v) + "$" + size(v, v % 1 ? 2 : 0);
export const times = (v) => (v == null ? "–" : neg(v) + size(v, 1) + "×");
/** Whole millions for statement tables: 92,279 and (1,250) the way annual reports print them. */
export const table = (v) => { if (v == null) return "–"; const a = Math.abs(v), t = a.toLocaleString("en-US", { maximumFractionDigits: a >= 100 || Number.isInteger(+a.toFixed(3)) ? 0 : 1 }); return v < 0 && t !== "0" ? `(${t})` : t; };
/** Round steps for a chart scale. */
export const step = (range, n = 3) => { const r = range / n || 1, p = 10 ** Math.floor(Math.log10(r)), f = r / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; };
