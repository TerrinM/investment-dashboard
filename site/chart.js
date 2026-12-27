// The arithmetic behind a chart: its scale, its lines and where its labels go. Heights and widths are percentages of the plot.
import { step } from "./format.js";
const tidy = (x) => +x.toFixed(2);
/** A scale from zero (or the lowest loss) to a round number above the highest value. */
export function scale(series, lines = 3) {
  const v = series.flat().filter((x) => x != null); if (!v.length) return null;
  const top = Math.max(0, ...v), low = Math.min(0, ...v), s = step(top - low, lines), hi = Math.ceil(top / s - 1e-9) * s || (low < 0 ? 0 : s), lo = low < 0 ? low - (hi - low) * 0.05 : 0, ticks = [];
  for (let k = Math.ceil(lo / s); k * s <= hi + s * 1e-9; k++) ticks.push(+(k * s).toPrecision(12));
  return { lo, hi, ticks, y: (x) => tidy(100 - ((x - lo) / (hi - lo)) * 100) };
}
export const across = (i, n) => tidy(n < 2 ? 100 : (i / (n - 1)) * 100);
export function path(values, y) {
  let d = ""; const n = values.length, gap = (i) => values[i] == null;
  values.forEach((v, i) => { if (v == null) return; const first = i === 0 || gap(i - 1), last = i === n - 1 || gap(i + 1); d += `${first ? "M" : "L"}${across(i, n)} ${tidy(y(v))}` + (first && last ? "h0" : ""); }); return d;
}
/** Moves labels that would overlap apart, keeping them inside the plot. Positions are the middles of labels one gap tall. */
export function spread(at, gap, height) {
  const out = [], groups = [], mid = (g) => Math.min(height - (g.length * gap) / 2, Math.max((g.length * gap) / 2, g.reduce((t, i) => t + at[i], 0) / g.length));
  for (const i of at.map((_, i) => i).sort((a, b) => at[a] - at[b])) { let g = [i]; while (groups.length && mid(groups.at(-1)) + (groups.at(-1).length * gap) / 2 > mid(g) - (g.length * gap) / 2) g = [...groups.pop(), ...g]; groups.push(g); }
  for (const g of groups) g.forEach((i, k) => (out[i] = mid(g) + (k - (g.length - 1) / 2) * gap)); return out;
}
/** The shape between a line and the zero line, for a company shown on its own. */
export function under(values, y, zero) {
  const n = values.length, runs = []; values.forEach((v, i) => { if (v == null) return; if (i && values[i - 1] != null) runs.at(-1).push(i); else runs.push([i]); });
  return runs.filter((r) => r.length > 1).map((r) => `M${r.map((i) => `${across(i, n)} ${tidy(y(values[i]))}`).join("L")}L${across(r.at(-1), n)} ${zero}L${across(r[0], n)} ${zero}Z`).join("");
}
