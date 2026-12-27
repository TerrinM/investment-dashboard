// What someone has chosen to see: the start, saved choices put right, and links that open on the same view.
import { METRICS, STATEMENTS } from "./metrics.js";
export const MOST = 6, TABLES = [["worth", "Price and value"], ["books", "Financial statements"]];
export const START = { list: ["MSFT", "AAPL", "NVDA"], on: ["MSFT", "AAPL", "NVDA"], colours: {}, who: null, per: "q", own: false, range: { q: [19, 0], a: [4, 0], y: [4, 0] }, shown: ["rev", "g", "eps", "om", "fcf", "cxr"], tables: TABLES.map((t) => t[0]), view: "line", book: "income", bookOf: null, prices: {} };

/** Saved choices, with anything missing, outdated or damaged put right. */
export function clean(saved) {
  const s = { ...START, ...saved }, among = (a, all, or) => (Array.isArray(a) ? all.filter((x) => a.includes(x)) : or), one = (x, all, or) => (all.includes(x) ? x : or);
  const names = Array.isArray(s.list) ? [...new Set(s.list.filter((t) => typeof t === "string" && t))].slice(0, MOST) : START.list, free = new Set(Array(MOST).keys()), colours = {};
  for (const t of names) if (free.delete(s.colours?.[t])) colours[t] = s.colours[t]; for (const t of names) if (colours[t] == null) { colours[t] = Math.min(...free); free.delete(colours[t]); }
  const range = Object.fromEntries(Object.entries(START.range).map(([k, full]) => { const r = s.range?.[k]; return [k, Array.isArray(r) && r.every(Number.isInteger) && r[0] > r[1] && r[1] >= 0 && r[0] <= full[0] ? r : full]; }));
  const prices = Object.fromEntries(Object.entries(s.prices ?? {}).filter(([, p]) => Array.isArray(p) && p[0] > 0 && /^\d{4}-\d\d-\d\d$/.test(p[1])));
  return { list: names, colours, on: among(s.on, names, names), who: one(s.who, names, null), per: one(s.per, ["q", "a", "y"], "q"), own: s.own === true, range, shown: among(s.shown, METRICS.map((m) => m.id), START.shown), tables: among(s.tables, START.tables, START.tables), view: one(s.view, ["line", "bar", "table"], "line"), book: one(s.book, STATEMENTS.map((x) => x.id), "income"), bookOf: one(s.bookOf, names, null), prices };
}

const BY = { a: "year", y: "to-date" }, AS = { bar: "bars", table: "table" }, back = (words, x) => Object.keys(words).find((k) => words[k] === x);
/** The companies a link carries: those on show, or all of them when none is. */
export function linked(s) { const seen = s.list.filter((t) => s.on.includes(t) || t === s.who); return seen.length ? seen : s.list; }
/** The part of a link after #, which opens the dashboard on what is on show. Whatever is as at the start is left out. */
export function toLink(s) {
  const list = linked(s), q = [["c", list]], add = (k, v, start) => String(v) !== String(start) && q.push([k, v]);
  add("only", s.who, null); add("by", BY[s.per]); add("fiscal", s.own ? "yes" : "no", "no"); add("dates", s.range[s.per].join("-"), START.range[s.per].join("-")); add("as", AS[s.view]); add("charts", s.shown, START.shown); add("tables", s.tables, START.tables); add("page", s.book, START.book); add("of", list.includes(s.bookOf) ? s.bookOf : null, null);
  add("price", list.filter((t) => s.prices[t]).map((t) => [t, ...s.prices[t]].join(":")), ""); return q.map(([k, v]) => `${k}=${v}`).join("&");
}
/** What a link asks for, or null if it isn't one of ours. */
function fromLink(hash) {
  const q = new URLSearchParams(hash.replace(/^#/, "")), many = (k, or) => (q.has(k) ? q.get(k).split(",").map((x) => x.trim()).filter(Boolean) : or), list = many("c", []).map((t) => t.toUpperCase()).filter((t) => /^[A-Z][A-Z0-9]{0,5}([.-][A-Z0-9]{1,3})?$/.test(t)); if (!list.length) return null;
  const per = back(BY, q.get("by")) ?? "q", dates = q.get("dates")?.split("-").map(Number), prices = Object.fromEntries(many("price", []).map((x) => x.split(":")).map(([t, v, d]) => [t, [+v, d]]));
  return { ...START, list, on: list, who: q.get("only"), per, own: q.get("fiscal") === "yes", range: { ...START.range, ...(dates && { [per]: dates }) }, view: back(AS, q.get("as")) ?? "line", shown: many("charts", START.shown), tables: many("tables", START.tables), book: q.get("page"), bookOf: q.get("of"), prices };
}
export const isLink = (hash) => fromLink(hash) != null;
/** Someone's saved choices with a link laid over them. The link decides what is on show; of two share prices, the newer one stays. */
export function opened(saved, hash) {
  const link = fromLink(hash); if (!link) return clean(saved); const theirs = clean(link).prices, mine = Object.entries(clean(saved).prices).filter(([t, p]) => !(theirs[t]?.[1] > p[1])); return clean({ ...link, prices: { ...theirs, ...Object.fromEntries(mine) } });
}
