// Every measure on the dashboard, and how it is worked out from quarterly figures.
import { usd, axisUsd, pct, change, dollars, axisDollars } from "./format.js";
import { lastQuarter } from "./periods.js";
/** A fiscal year ("2025") or a year to date ("2025.3", three quarters) as the figures filed for it are named; null for any other stretch. */
const filedAs = (r, w) => { const f = r.f0 + w[0], n = w.length; return f % 4 || n < 2 || n > 4 ? null : n === 4 ? f / 4 : `${f / 4}.${n}`; };
/** A period's total: the company's own figure for it where one is kept, otherwise the quarters added up. */
const filedSum = (r, k, w) => { const n = filedAs(r, w); return n == null ? null : r.y?.[k]?.[n] ?? null; };
const sum = (r, k, w) => { const y = filedSum(r, k, w); if (y != null) return y; let t = 0; for (const i of w) { const x = r.v[k]?.[i]; if (x == null) return null; t += x; } return Math.round(t * 1e6) / 1e6; };      // 0.1 + 0.2 − 0.3 is a hair more than nothing for a computer
const end = (r, k, w) => r.v[k]?.[w.at(-1)] ?? null, back = (w) => w.map((i) => i - 4);
/** More than a hundred times the other figure says nothing: that one is next to nothing. */
const beside = (a, b) => a != null && b > 0 && Math.abs(a) <= 100 * b, rise = (a, b) => (beside(a, b) ? (a / b - 1) * 100 : null);
const share = (a, b) => (beside(a, b) ? (a / b) * 100 : null), minus = (a, b) => (a == null || b == null ? null : a - b), add = (a, b) => (a == null || b == null ? null : a + b);
const flow = (k) => (r, w) => sum(r, k, w), ofSales = (k) => (r, w) => share(sum(r, k, w), sum(r, "rev", w));
const grew = (f) => (r, w) => (w[0] < 4 ? null : rise(f(r, w), f(r, back(w))));
/** Sales growth, like for like: where a company restated after selling a division, r.ly and r.like hold the two figures that can be compared for a year (to date) or a quarter, or 0 if none can. */
const sold = (r, w) => { if (w[0] < 4) return null; const n = filedAs(r, w), own = n == null ? null : r.ly?.[n]; if (own) return rise(...own);
  if ((n != null && w.length === 4) || [w, back(w)].some((x) => filedSum(r, "rev", x) != null)) return grew(flow("rev"))(r, w);
  let a = 0, b = 0; for (const i of w) { const q = r.like?.[i], [x, y] = q === 0 ? [] : q ?? [r.v.rev?.[i], r.v.rev?.[i - 4]]; if (x == null || y == null) return null; a += x; b += y; } return rise(a, b); };
const year = (r, w) => { const z = w.at(-1); return z < 3 ? null : [z - 3, z - 2, z - 1, z]; };
const eps = (r, w) => sum(r, "eps", w);
const free = (r, w) => minus(sum(r, "ocf", w), sum(r, "cx", w));
const net = (r, w) => (r.bank ? null : minus(end(r, "cash", w), end(r, "debt", w)));
const onEquity = (r, w) => { const t = year(r, w); if (!t) return null; const a = end(r, "eq", w), b = r.v.eq?.[w.at(-1) - 4] ?? a; return share(sum(r, "ni", t), a == null || a <= 0 || b <= 0 ? null : (a + b) / 2); };

const money = { kind: "money", say: usd, axis: axisUsd }, percent = { kind: "percent", say: (v) => pct(v), axis: (v) => pct(v, v % 1 ? 1 : 0) }, growth = { kind: "growth", say: (v) => change(v), axis: (v) => (v ? change(v, v % 1 ? 1 : 0) : "0%") }, each = { kind: "money", say: dollars, axis: axisDollars };
/** True when a period cuts through a total that was shared out over several quarters, so its own part is an estimate. */
const rough = (uses, back) => (r, w) => uses.some((k) => { const e = r.est?.[k]; return e && [w, ...(back ? [w.map((i) => i - 4)] : [])].some((q) => q.some((i) => e.includes(i)) && (k === "sh" || k === "eps" || e.includes(q[0] - 1) || e.includes(q.at(-1) + 1))); });
export const METRICS = [
  { id: "rev", uses: ["rev"], group: "Growth", name: "Revenue", ...money, of: flow("rev") },
  { id: "g", uses: ["rev"], group: "Growth", name: "Revenue growth", more: "from a year earlier", ...growth, of: sold },
  { id: "ni", uses: ["ni"], group: "Growth", name: "Net income", ...money, of: flow("ni") },
  { id: "eps", uses: ["eps"], group: "Growth", name: "Earnings per share", ...each, of: eps },
  { id: "epsg", uses: ["eps"], group: "Growth", name: "Earnings per share growth", more: "from a year earlier", ...growth, of: grew(eps) },
  { id: "gm", uses: ["gp", "rev"], group: "Profitability", name: "Gross margin", ...percent, of: ofSales("gp") },
  { id: "om", uses: ["oi", "rev"], group: "Profitability", name: "Operating margin", ...percent, of: ofSales("oi") },
  { id: "nm", uses: ["ni", "rev"], group: "Profitability", name: "Net margin", ...percent, of: ofSales("ni") },
  { id: "roe", uses: ["ni"], group: "Profitability", name: "Return on equity", more: "over 12 months", ...percent, of: onEquity },
  { id: "fcf", uses: ["ocf", "cx"], group: "Cash", name: "Free cash flow", ...money, of: free },
  { id: "cxr", uses: ["cx", "rev"], group: "Cash", name: "Capital spending", more: "as a share of revenue", ...percent, of: ofSales("cx") },
  { id: "rdr", uses: ["rd", "rev"], group: "Cash", name: "Research spending", more: "as a share of revenue", ...percent, of: ofSales("rd") },
  { id: "ret", uses: ["bb", "dv"], group: "Cash", name: "Buybacks and dividends", ...money, of: (r, w) => add(sum(r, "bb", w), sum(r, "dv", w)) },
  { id: "net", uses: [], group: "Financial strength", name: "Cash minus debt", ...money, of: net },
  { id: "sh", uses: ["sh"], group: "Financial strength", name: "Share count", more: "change from a year earlier", ...growth, say: (v) => change(v, Math.abs(v) < 999.5 ? 1 : 0), of: grew((r, w) => end(r, "sh", w)) },
];
for (const m of METRICS) m.rough = rough(m.uses, ["g", "epsg", "sh"].includes(m.id));

/** How a figure compares with the same period a year earlier, in words. */
export function yearOn(m, r, w) {
  if (w[0] < 4) return ""; const a = m.of(r, w), b = m.of(r, back(w)); if (a == null || b == null) return ""; const from = " from a year earlier", same = "little changed" + from;
  if (m.kind === "percent") { const d = Math.round(a - b); return d ? `${d < 0 ? "−" : "+"}${Math.abs(d)} point${Math.abs(d) === 1 ? "" : "s"}${from}` : same; }
  if (m.kind === "money" && b > 0 && a >= 0) { const g = m.id === "rev" ? sold(r, w) : (a / b - 1) * 100, d = change(g); return g == null ? "" : d === "0%" ? same : d + from; } return `was ${m.say(b)} a year earlier`;
}

/** Of a company's share splits, [day, new shares for one old][], those its last report doesn't know. 0 stands for a part of the company that left, null for a jump in price nobody can explain yet.
 *  A report counts shares as they are on the day it is filed, but sales and earnings only up to the end of its quarter. */
export const splitSince = (r, splits = []) => splits.filter(([day, n]) => day > ((n && r.r?.[1]) || r.e.at(-1)));
/** What you pay and what you get for it: last twelve months, at a share price that may not be known. What doesn't go together is left out: waits says until when, "count" of the shares or "report".
 *  r.others: a large part belongs to owners whose shares aren't listed. They are "in" the count of shares or "out" of it, but never in earnings and the average number of shares. */
export function valuation(r, today, splits) {
  const since = splitSince(r, splits).map(([, n]) => n), left = since.includes(0), price = today > 0 && !since.includes(null) ? since.reduce((p, n) => p * (n || 1), today / (r.ads ?? 1)) : null;      // for a share as the last report counts them. ads: how many of those one listed share stands for
  const z = lastQuarter(r), t = z < 3 ? null : [z - 3, z - 2, z - 1, z], get = (f) => (t ? f(r, t) : null), shares = r.so?.[0] ?? r.v.sh?.[z] ?? null, end = r.e.at(-1), counted = r.so?.[1] ?? end;
  const [deal, paid] = r.deal ?? [], waits = deal > counted && paid ? "count" : deal && counted > end && !r.others && shares > 1.1 * r.v.sh?.[z] ? "report" : null, apart = left || waits;      // deal: a large purchase or sale since the last quarter. paid: new shares may have paid for it
  const e = left ? null : get(eps), n = left || r.others ? null : get(flow("ni")), s = get(flow("rev")), f = get(free), cap = price > 0 && shares && waits !== "count" && r.others !== "out" ? price * shares : null, old = cap && (counted < end || deal > counted || r.so?.[2]);      // old: the shares were counted too early, or some of them had to be worked out
  return { cap, waits, rough: [...(old ? ["cap"] : []), ...(cap && !apart && (old || deal) ? ["ps", "fcfy"] : []), ...(old && e == null && !left ? ["pe"] : [])], pe: e == null ? (cap && n > 0 ? cap / n : null) : price > 0 && e > 0 ? price / e : null, ps: cap && s > 0 && cap <= 1000 * s && !apart ? cap / s : null, fcfy: cap && f != null && !apart ? (f / cap) * 100 : null, g: get(sold), om: get(ofSales("oi")), net: get(net), ret: get((x, w) => add(sum(x, "bb", w), sum(x, "dv", w))) };
}

/** Statement lines, in the order annual reports use. Total lines are bold; balances are taken on the last day, the rest added up. */
const line = (name, uses, of, o = {}) => ({ name, of, rough: rough(uses), ...o }), bal = (name, k, o) => line(name, [], (r, w) => end(r, k, w), o), sums = (name, k, o) => line(name, [k], flow(k), o);
export const STATEMENTS = [
  { id: "income", name: "Income", lines: [sums("Revenue", "rev", { total: true }), sums("Cost of revenue", "cost"), sums("Gross profit", "gp", { total: true }), sums("Research and development", "rd"), sums("Selling, general and administrative", "sga"), sums("Operating income", "oi", { total: true }), sums("Income before tax", "pti"), sums("Income tax", "tax"), sums("Net income", "ni", { total: true }), line("Earnings per share", ["eps"], eps, { say: dollars }), line("Shares, diluted (millions)", ["sh"], (r, w) => end(r, "sh", w))] },
  { id: "balance", name: "Balance sheet", lines: [bal("Cash and investments", "cash"), bal("Receivables", "rec"), bal("Inventory", "inv"), bal("Current assets", "ca", { total: true }), bal("Property and equipment", "ppe"), bal("Goodwill", "gw"), bal("Total assets", "ta", { total: true }), bal("Current liabilities", "cl"), bal("Debt", "debt"), bal("Total liabilities", "tl", { total: true }), bal("Shareholders’ equity", "eq", { total: true })] },
  { id: "cash", name: "Cash flow", lines: [sums("Cash from operations", "ocf", { total: true }), sums("Depreciation and amortization", "da"), sums("Stock-based pay", "sbc"), sums("Capital spending", "cx"), line("Free cash flow", ["ocf", "cx"], free, { total: true }), sums("Share buybacks", "bb"), sums("Dividends paid", "dv")] },
];

/** Where a company's sales step up or down only because it restated them, as after the sale of a division: where growth as it looks starts to be far from growth like for like. */
export function restated(r, tl) {
  const gap = tl.slots.map((s) => { const w = tl.window(r, s), a = w && grew(flow("rev"))(r, w), b = w && sold(r, w); return a == null ? 0 : b == null ? 1 : Math.abs((100 + a) / (100 + b) - 1); }), starts = [];
  gap.forEach((x, j) => { if (x <= 0.015) return; if (j && (gap[j - 1] <= 0.015 || (j === 1 && tl.mode !== "q"))) starts.push({ slot: tl.slots[j], most: 0 }); if (starts.length) starts.at(-1).most = Math.max(starts.at(-1).most, x); });
  return starts.filter((x) => x.most > 0.05).map((x) => x.slot);
}
