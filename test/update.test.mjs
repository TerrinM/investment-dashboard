import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import zlib from "node:zlib";
import { joinFacts, usable, bySize, pack, unpack, newestReport, mainTicker, withReports, filedUnder, recentQuarters, record, newFilings } from "../update/update.mjs"; import { extract } from "../update/extract.mjs";
const real = (t) => JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(`./fixtures/${t}.json.gz`, import.meta.url))));

test("a company that moved to a new SEC number keeps its history", () => {      // Exxon, July 2026
  const r = extract(joinFacts(real("XOM"), real("XOMNEW"))), i = (e) => r.e.indexOf(e); assert.equal(r.cik, 2115436); assert.equal(r.e.length, 28); assert.equal(r.e.at(-1), "2026-09-30");
  assert.equal(r.v.rev[i("2026-09-30")], 113164); assert.equal(r.v.rev[i("2026-06-30")], 116017); assert.equal(r.v.ni[i("2026-09-30")], 15413); assert.equal(r.v.eps[i("2026-09-30")], 3.72); assert.ok(r.v.rev.slice(-21).every((x) => x > 60000)); assert.equal((r.f0 + 27) % 4, 2);
});
test("joining leaves both originals as they were", () => { const a = real("XOM"), n = a.facts["us-gaap"].NetIncomeLoss.units.USD.length; joinFacts(a, real("XOMNEW")); assert.equal(a.facts["us-gaap"].NetIncomeLoss.units.USD.length, n); });
test("gold and bitcoin trusts are left out, companies stay in", () => {
  const rec = { v: { rev: [1, 2, 3, 4], ni: [1, 1, 1, 1] }, e: ["a", "b", "c", "d"] }; assert.equal(usable(rec, { sic: "6221" }), false); assert.equal(usable(rec, { sic: "7372" }), true);
  assert.equal(usable({ v: { ni: [1, 1, 1, 1] }, e: ["a", "b", "c", "d"] }, { sic: "2834" }), true); assert.equal(usable({ v: { ni: [1, 1] }, e: ["a", "b"] }, { sic: "7372" }), false); assert.equal(usable(null, { sic: "7372" }), false);
  assert.equal(usable({ v: { ni: [1, 1, 1, 1] }, e: ["a", "b", "c", "d"] }, { sic: "6770" }), false);      // shell companies looking for something to buy
});
test("the largest companies come first, and a market value typed in the wrong unit does not jump the queue", () => {
  const rec = (rev, eq) => ({ v: { rev: Array(4).fill(rev / 4), eq: Array(4).fill(eq) } }); assert.ok(bySize(rec(250000, 160000), 4.2e6) > bySize(rec(5000, 7000), 3.5e5)); assert.ok(bySize(rec(5000, 7000), 3.5e5) > bySize(rec(3000, 1500), 1e5)); assert.ok(bySize(rec(60000, 50000), 1.6e5) > bySize(rec(3000, 1500), 1e5));
});
test("a company that has just gone public, or filed its market value in millions, is placed by its sales and equity", () => {
  const rec = (rev, eq) => ({ v: { rev: Array(4).fill(rev / 4), eq: Array(4).fill(eq) } }); assert.ok(bySize(rec(20000, 40000), 0) > bySize(rec(5000, 7000), 3e4)); assert.ok(bySize(rec(5000, 6000), 326) > bySize(rec(900, 800), 2000)); assert.equal(bySize(rec(5000, 7000), 3e4), 3e4); assert.equal(bySize(rec(900, 800), 300), 300);
});
test("data files hold every company once and can be read back", () => {
  const all = Array.from({ length: 7 }, (_, i) => ({ t: "T" + i, n: "Name " + i, cik: i, e: ["2026-09-30"], v: { rev: [i] }, words: i ? "" : "extra" })), out = pack(all, 3, "2026-12-27"); assert.deepEqual(Object.keys(out).sort(), ["c00.json", "c01.json", "c02.json", "index.json"]);
  const index = JSON.parse(out["index.json"]); assert.equal(index.made, "2026-12-27"); assert.equal(index.companies.length, 7); assert.deepEqual(index.companies[0].slice(0, 4), ["T0", "Name 0", 0, "extra"]); assert.equal(index.companies[6][2], 2);
  assert.deepEqual(unpack(out).map((r) => r.t), all.map((r) => r.t)); assert.equal(JSON.parse(out["c02.json"]).T6.n, "Name 6");
});
test("the newest quarterly or annual report is found, letters and amendments aside", () => {
  const subs = { filings: { recent: { form: ["8-K", "10-Q/A", "10-Q", "10-K"], accessionNumber: ["1", "2", "3", "4"], reportDate: ["2026-12-01", "2026-09-30", "2026-09-30", "2026-06-30"], filingDate: ["2026-12-02", "2026-12-01", "2026-11-02", "2026-08-01"] } } }; assert.deepEqual(newestReport(subs), { id: "3", end: "2026-09-30", filed: "2026-11-02" }); assert.equal(newestReport({ filings: { recent: { form: [], accessionNumber: [], reportDate: [], filingDate: [] } } }), null);
});
test("a company goes by its common shares, not by a preferred share listed first", () => {
  assert.equal(mainTicker(["CMS-PB", "CMSA", "CMS"]), "CMS"); assert.equal(mainTicker(["BRK-B", "BRK-A"]), "BRK.B"); assert.equal(mainTicker(["GOOGL", "GOOG"]), "GOOGL");
  assert.equal(mainTicker(["SCE-PG", "SCE-PL"]), null); assert.equal(mainTicker(["ATH-PA", "ATH-PB", "ATHS"]), null); assert.equal(mainTicker(["PHXE-P"]), null); assert.equal(mainTicker([]), null); assert.equal(mainTicker(undefined), null);
});
test("reports the SEC stored under a subsidiary's number are brought back, and nothing else from there", () => {      // NextEra and Florida Power & Light, 2026
  const row = (accn, end, val) => ({ start: end.slice(0, 4) + "-01-01", end, val, accn, form: "10-Q", filed: end }), file = (cik, entityName, rows) => ({ cik, entityName, facts: { "us-gaap": { Revenues: { units: { USD: rows } } } } });
  const subs = { filings: { recent: { accessionNumber: ["P-3", "P-2", "P-1"] } } }, parent = file(1, "PARENT", [row("P-1", "2026-03-31", 7000)]), sub = file(2, "SUB", [row("P-2", "2026-06-30", 8000), row("S-9", "2026-06-30", 5000)]);
  const out = withReports(parent, sub, subs); assert.deepEqual(out.facts["us-gaap"].Revenues.units.USD.map((x) => x.val).sort(), [7000, 8000]); assert.equal(out.cik, 1); assert.equal(out.entityName, "PARENT"); assert.equal(parent.facts["us-gaap"].Revenues.units.USD.length, 1);
});
test("the number a report is stored under is read from the SEC's summaries", () => {
  const at = filedUnder([{ data: [{ accn: "P-3", cik: 2 }, { accn: "Q-1", cik: 5 }] }, null, { data: [{ accn: "P-2", cik: 3 }] }]); assert.equal(at.get("P-3"), 2); assert.equal(at.get("P-2"), 3); assert.equal(at.get("X"), undefined);
  assert.deepEqual(recentQuarters("2026-12-27"), ["2026Q4", "2026Q3", "2026Q2"]); assert.deepEqual(recentQuarters("2027-02-01"), ["2027Q1", "2026Q4", "2026Q3"]);
});
test("a company whose figures come without an SEC number gets it from its list of filings", () => {      // ZeroStack
  const row = (q, end, val) => ({ start: q, end, val, accn: end, form: "10-Q", filed: end }), facts = { cik: "", facts: { "us-gaap": { NetIncomeLoss: { units: { USD: [["2025-10-01", "2025-12-31"], ["2026-01-01", "2026-03-31"], ["2026-04-01", "2026-06-30"], ["2026-07-01", "2026-09-30"]].map(([a, b]) => row(a, b, 5e6)) } } } } };
  assert.equal(record(facts, { cik: "0001745078", name: "TEST CO", tickers: ["ZSTK"], sic: "7372" }).cik, 1745078);
});

// ---- looking for new reports, with the SEC's answers played from files ----
const NEW = { id: "0001193125-26-436133", filed: "2026-10-28" }, list = (over) => ({ cik: "0000789019", name: "MICROSOFT CORP", tickers: ["MSFT"], sic: "7372", filings: { recent: { form: ["10-Q"], accessionNumber: [NEW.id], reportDate: ["2026-09-30"], filingDate: [NEW.filed] } }, ...over });
const only = (facts, keep) => ({ ...facts, facts: Object.fromEntries(Object.entries(facts.facts).map(([ns, tags]) => [ns, Object.fromEntries(Object.entries(tags).map(([t, x]) => [t, { units: Object.fromEntries(Object.entries(x.units).map(([u, rows]) => [u, rows.filter(keep)])) }]))])) });
const before = () => ({ ...record(only(real("MSFT"), (r) => r.filed < NEW.filed), list()), n: "Microsoft", words: "windows" }), playing = (facts, subs = list()) => { const asked = []; return Object.assign(async (url) => { asked.push(url); return url.includes("/submissions/") ? subs : url.includes("/companyfacts/") ? facts : { data: [] }; }, { asked }); };

test("a new report is read in, and the company keeps its name and place", async () => {
  const was = before(), other = { ...was, t: "SAME", cik: 5, r: [NEW.id, NEW.filed] }; assert.equal(was.v.rev.at(-1), 90007); const out = await newFilings([other, was], { ask: playing(real("MSFT")), today: "2026-10-29" });
  assert.deepEqual(out.changed, ["MSFT"]); assert.deepEqual([out.failed, out.held, out.silent], [[], [], false]); assert.equal(out.all[0], other); const now = out.all[1]; assert.equal(now.v.rev.at(-1), 92279); assert.equal(now.e.at(-1), "2026-09-30"); assert.deepEqual([now.t, now.n, now.words, now.r], ["MSFT", "Microsoft", "windows", [NEW.id, NEW.filed]]);
});
test("a report whose figures the SEC has not read in yet waits for the next time", async () => {
  const was = before(), out = await newFilings([was], { ask: playing(only(real("MSFT"), (r) => r.accn !== NEW.id)), today: "2026-10-29" }); assert.deepEqual([out.changed, out.failed, out.held], [[], [], []]); assert.equal(out.all[0], was);
});
test("an update that would lose old quarters is held back for a week", async () => {
  const was = before(), part = only(real("MSFT"), (r) => r.filed >= "2026-01-01"), at = (today) => newFilings([was], { ask: playing(part), today }); let out = await at("2026-10-29"); assert.deepEqual([out.changed, out.held], [[], ["MSFT"]]); assert.equal(out.all[0], was);
  out = await at("2026-11-05"); assert.deepEqual([out.changed, out.held], [["MSFT"], []]); assert.equal(out.all[0].v.rev.at(-1), 92279);
});
test("when the SEC stops answering, the search ends early and says so", async () => {
  const was = before(), many = Array.from({ length: 400 }, (_, i) => ({ ...was, t: "T" + i, cik: i + 1 })); let n = 0; const ask = async () => { n++; return null; }, out = await newFilings(many, { ask, today: "2026-10-29" }); assert.equal(out.silent, true); assert.ok(n < 60, `${n} questions`); assert.deepEqual(out.changed, []);
  let k = 0; const now = await newFilings(many, { ask: async (url) => (url.includes("/submissions/") && ++k % 3 ? list({ filings: { recent: { form: [], accessionNumber: [], reportDate: [], filingDate: [] } } }) : null), today: "2026-10-29" }); assert.equal(now.silent, false, "a few without an answer are normal"); assert.ok(now.failed.length > 100);
});
