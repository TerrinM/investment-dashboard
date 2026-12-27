// The figures that are about to go online. Run after every update: if one of these fails, the old figures stay.
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs";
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
test("the companies shown at first are the same in both places, and dated the same", () => { assert.equal(start.made, index.made); assert.match(index.made, /^\d{4}-\d\d-\d\dT\d\d:\d\dZ$/); for (const t of ["MSFT", "AAPL", "NVDA"]) assert.deepEqual(start.companies[t], of(index.companies.find((c) => c[0] === t)), t); });
test("share prices, once they have come in, are real numbers with a date, for most companies", { skip: !fs.existsSync(new URL("prices.json", DATA)) }, () => {
  const { day, prices } = read("prices.json"), known = index.companies.filter((c) => prices[c[0]] != null).length; assert.match(day, /^\d{4}-\d\d-\d\d$/); assert.ok(day < soon); assert.ok(known > index.companies.length / 2, `${known} of ${index.companies.length} companies`);
  for (const [t, x] of Object.entries(prices)) { const [price, on = day] = [x].flat(); assert.ok(Number.isFinite(price) && price > 0, `${t} ${price}`); assert.ok(/^\d{4}-\d\d-\d\d$/.test(on) && on <= day, `${t} ${on}`); }
});
