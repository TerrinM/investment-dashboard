// The figures that are about to go online. Run after every update: if one of these fails, the old figures stay.
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import { valuation } from "../site/metrics.js";
const DATA = new URL("../site/data/", import.meta.url), read = (f) => JSON.parse(fs.readFileSync(new URL(f, DATA), "utf8")), index = read("index.json"), start = read("start.json"), parts = new Map([...new Set(index.companies.map((c) => c[2]))].map((k) => [k, read(`c${String(k).padStart(2, "0")}.json`)])), of = (c) => parts.get(c[2])[c[0]], soon = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10);

test("every company in the list has its figures, and there are as many as there should be", () => {
  assert.ok(index.companies.length >= 2000, `${index.companies.length} companies`); assert.equal(new Set(index.companies.map((c) => c[0])).size, index.companies.length, "a ticker is there twice"); assert.equal(index.companies.length, [...parts.values()].reduce((n, p) => n + Object.keys(p).length, 0)); for (const c of index.companies) assert.equal(of(c)?.n, c[1], c[0]);
});
test("quarters run in order, end by now, and every line is as long as the list of quarters", () => {
  for (const c of index.companies) { const r = of(c); assert.ok(r.e.length >= 4 && r.e.every((e, i) => /^\d{4}-\d\d-\d\d$/.test(e) && (!i || e > r.e[i - 1])), c[0]); assert.ok(r.e.at(-1) < soon, `${c[0]} ends ${r.e.at(-1)}`); for (const [k, v] of Object.entries(r.v)) assert.ok(v.length === r.e.length && v.every((x) => x === null || Number.isFinite(x)), `${c[0]} ${k}`); }
});
test("nearly every company has recent sales or profit", () => {
  const year = new Date(Date.now() - 300 * 864e5).toISOString().slice(0, 10), bare = index.companies.filter((c) => { const r = of(c); return r.e.at(-1) < year || !["rev", "ni"].some((k) => r.v[k]?.slice(-2).some((x) => x != null)); }); assert.ok(bare.length < index.companies.length * 0.03, `${bare.length} without: ${bare.slice(0, 20).map((c) => c[0])}`);
});
test("a purchase or sale since the last report has its day, after that report's quarter", () => { for (const c of index.companies) { const { deal, e } = of(c); if (deal) assert.ok(/^\d{4}-\d\d-\d\d$/.test(deal[0]) && deal[0] > e.at(-1) && deal[0] < soon && [undefined, 1].includes(deal[1]), `${c[0]} ${deal}`); } });
test("the companies shown at first are the same in both places, and dated the same", () => { assert.equal(start.made, index.made); assert.match(index.made, /^\d{4}-\d\d-\d\dT\d\d:\d\dZ$/); for (const t of ["MSFT", "AAPL", "NVDA"]) assert.deepEqual(start.companies[t], of(index.companies.find((c) => c[0] === t)), t); });
test("share prices, once they have come in, are real numbers with a date, for most companies", { skip: !fs.existsSync(new URL("prices.json", DATA)) }, () => {
  const { day, prices } = read("prices.json"), known = index.companies.filter((c) => prices[c[0]] != null).length; assert.match(day, /^\d{4}-\d\d-\d\d$/); assert.ok(day < soon); assert.ok(known > index.companies.length / 2, `${known} of ${index.companies.length} companies`);
  for (const [t, x] of Object.entries(prices)) { const [price, on = day] = [x].flat(); assert.ok(Number.isFinite(price) && price > 0, `${t} ${price}`); assert.ok(/^\d{4}-\d\d-\d\d$/.test(on) && on <= day, `${t} ${on}`); }
});
test("share splits have their day and a number, and with them nearly every company has a market value, and few have one above a trillion dollars", { skip: !fs.existsSync(new URL("prices.json", DATA)) }, () => {
  const { day, prices, splits = {}, watch = {} } = read("prices.json"); for (const [t, all] of Object.entries(splits)) for (const [on, n] of all) assert.ok(/^\d{4}-\d\d-\d\d$/.test(on) && on < soon && (n === null || (Number.isFinite(n) && n >= 0 && n < 1000)), `${t} ${on} ${n}`); for (const [t, [on, r]] of Object.entries(watch)) assert.ok(on <= day && r > 0, t);
  const rows = index.companies.map((c) => [c[0], valuation(of(c), [prices[c[0]]].flat()[0], splits[c[0]])]).filter(([, v]) => v.cap), huge = rows.filter(([, v]) => v.cap > 1e6);      // in December 2026: 11 companies. One that comes out wrong, or a newcomer that large, must not keep all the others from being brought up to date
  assert.ok(rows.length > index.companies.length * 0.8, `${rows.length} with a market value`); assert.ok(huge.length < index.companies.length / 50, huge.map(([t, v]) => `${t} ${Math.round(v.cap)}`).join(", "));
});
