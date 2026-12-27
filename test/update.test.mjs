import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import zlib from "node:zlib"; import { spawnSync } from "node:child_process";
import { joinFacts, usable, bySize, pack, unpack, counted, newestReport, events, mainTicker, withReports, filedUnder, recentQuarters, record, newFilings, newcomers } from "../update/update.mjs"; import { extract } from "../update/extract.mjs";
const real = (t) => JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(`./fixtures/${t}.json.gz`, import.meta.url))));

test("a company that moved to a new SEC number keeps its history", () => {      // Exxon, July 2026
  const r = extract(joinFacts(real("XOM"), real("XOMNEW"))), i = (e) => r.e.indexOf(e); assert.equal(r.cik, 2115436); assert.equal(r.e.length, 28); assert.equal(r.e.at(-1), "2026-09-30");
  assert.equal(r.v.rev[i("2026-09-30")], 113164); assert.equal(r.v.rev[i("2026-06-30")], 116017); assert.equal(r.v.ni[i("2026-09-30")], 15413); assert.equal(r.v.eps[i("2026-09-30")], 3.72); assert.ok(r.v.rev.slice(-21).every((x) => x > 60000)); assert.equal((r.f0 + 27) % 4, 2);
});
test("what a former parent goes on reporting as a subsidiary doesn't count", () => {      // Howard Hughes, 2026: the old number reports without the insurer that the new parent bought, and a week later
  const q = [["2025-10-01", "2025-12-31"], ["2026-01-01", "2026-03-31"], ["2026-04-01", "2026-06-30"], ["2026-07-01", "2026-09-30"]], row = (i, val, filed, form = "10-Q") => ({ start: q[i][0], end: q[i][1], val, accn: filed, form, filed });
  const file = (cik, sales, shares, later) => ({ cik, facts: { "us-gaap": { Revenues: { units: { USD: sales.map((x, i) => row(i, x * 1e6, [later ? "2026-02-26" : "2026-02-19", "2026-05-07", later ? "2026-08-12" : "2026-08-05", later ? "2026-11-12" : "2026-11-05"][i], i ? "10-Q" : "10-K")) } }, NetIncomeLoss: { units: { USD: sales.map((x, i) => row(i, x * 1e5, later ? "2026-11-12" : "2026-11-05")) } } }, dei: { EntityCommonStockSharesOutstanding: { units: { shares: [{ end: later ? "2026-11-12" : "2026-10-29", val: shares, accn: "c" + cik, form: "10-Q", filed: later ? "2026-11-12" : "2026-11-05" }] } } } } });
  const parent = file(1981792, [624.449, 235.917, 1122.327, 636.296], 59716007), old = file(1498828, [624.449, 235.917, 1009.186, 278.766], 10, true); old.facts["us-gaap"].Revenues.units.USD.unshift({ start: "2025-07-01", end: "2025-09-30", val: 390.235e6, accn: "before", form: "10-Q", filed: "2025-11-10" });
  const r = record(parent, { cik: "0001981792", name: "Howard Hughes Holdings Inc.", tickers: ["HHH"], sic: "6552" }, old, "2026-12-27"); assert.deepEqual(r.v.rev, [390.235, 624.449, 235.917, 1122.327, 636.296]); assert.deepEqual(r.so, [59.716, "2026-10-29"]);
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
test("a company stays in its file when others leave, and a new one takes a free place", () => {
  const all = Array.from({ length: 6 }, (_, i) => ({ t: "T" + i, n: "Name", cik: i, e: ["2026-09-30"], v: { rev: [i] } })), one = unpack(pack(all, 3, "x")), two = unpack(pack([...one.filter((r) => r.t !== "T1"), { t: "NEW", n: "New", cik: 9, e: ["2026-09-30"], v: { rev: [9] } }], 3, "y")), at = Object.fromEntries(two.map((r) => [r.t, r.k]));
  assert.deepEqual(at, { T0: 0, T2: 0, T3: 1, T4: 1, T5: 1, NEW: 0 }); assert.deepEqual(two.map((r) => r.t), ["T0", "T2", "T3", "T4", "T5", "NEW"]); assert.equal("k" in JSON.parse(pack(two, 3, "z")["c00.json"]).NEW, false); assert.deepEqual(Object.keys(pack([...two, { t: "MORE", n: "More", cik: 10, e: [], v: {} }], 3, "z")).sort(), ["c00.json", "c01.json", "c02.json", "index.json"]);
});
test("data files hold every company once and can be read back", () => {
  const all = Array.from({ length: 7 }, (_, i) => ({ t: "T" + i, n: "Name " + i, cik: i, e: ["2026-09-30"], v: { rev: [i] }, words: i ? "" : "extra" })), out = pack(all, 3, "2026-12-27"); assert.deepEqual(Object.keys(out).sort(), ["c00.json", "c01.json", "c02.json", "index.json"]);
  const index = JSON.parse(out["index.json"]); assert.equal(index.made, "2026-12-27"); assert.equal(index.companies.length, 7); assert.deepEqual(index.companies[0].slice(0, 4), ["T0", "Name 0", 0, "extra"]); assert.equal(index.companies[6][2], 2);
  assert.deepEqual(unpack(out).map((r) => r.t), all.map((r) => r.t)); assert.equal(JSON.parse(out["c02.json"]).T6.n, "Name 6");
});
test("the newest quarterly or annual report is found, letters and amendments aside", () => {
  const subs = { filings: { recent: { form: ["8-K", "10-Q/A", "10-Q", "10-K"], accessionNumber: ["1", "2", "3", "4"], reportDate: ["2026-12-01", "2026-09-30", "2026-09-30", "2026-06-30"], filingDate: ["2026-12-02", "2026-12-01", "2026-11-02", "2026-08-01"] } } }; assert.deepEqual(newestReport(subs), { id: "3", end: "2026-09-30", filed: "2026-11-02" }); assert.equal(newestReport({ filings: { recent: { form: [], accessionNumber: [], reportDate: [], filingDate: [] } } }), null);
});
test("what a company told the SEC between its reports is read with its dates; corrections are not news", () => {      // Kimberly-Clark, 2026
  const subs = { filings: { recent: { form: ["4", "8-K", "10-Q", "8-K/A", "8-K"], filingDate: ["2026-12-01", "2026-11-04", "2026-11-05", "2026-11-03", "2026-11-02"], reportDate: ["", "2026-11-02", "2026-09-30", "2026-10-28", "2026-10-30"], items: ["", "1.01,2.03,3.03,8.01,9.01", "", "2.02,9.01", "2.01,2.05,5.02,5.03,7.01,9.01"] } } };
  assert.deepEqual(events(subs), [{ filed: "2026-11-04", on: "2026-11-02", items: "1.01,2.03,3.03,8.01,9.01" }, { filed: "2026-11-02", on: "2026-10-30", items: "2.01,2.05,5.02,5.03,7.01,9.01" }]); assert.equal(events(null), null); assert.deepEqual(events({ filings: { recent: { form: ["10-Q"], filingDate: ["2026-11-05"] } } }), []);
});
test("companies with several kinds of shares get the share count that stands in their report", () => {      // Berkshire Hathaway, September 30, 2026: 481,584 class A shares of 1,500 class B each, and 1,405,974,025 class B
  const r = { t: "BRK.B", cik: 1067983 }, so = [2128.35, "2026-09-30"]; assert.deepEqual(counted(r), { ...r, so }); assert.deepEqual(counted({ ...r, so: [2140, "2026-02-01"] }).so, so, "an older count"); assert.deepEqual(counted({ ...r, so: [2100, "2027-02-10"] }).so, [2100, "2027-02-10"], "a newer count"); const other = { t: "MSFT", cik: 789019 }; assert.equal(counted(other), other); assert.equal(counted({ t: "ONC", cik: 1651308 }).ads, 13); assert.deepEqual(counted({ t: "GEF", cik: 43920, others: "out" }), { t: "GEF", cik: 43920, so: [46.168, "2026-07-27"] }, "all its shares are counted by hand");
});
test("companies with owners whose shares aren't listed are counted by hand, with all of them", () => {
  const r = { t: "IBKR", cik: 1381197, others: "out" }; assert.deepEqual(counted(r), { ...r, so: [1696.354, "2026-03-31"], others: "in" });
  const bx = { t: "BX", cik: 1393818, so: [751.115, "2026-10-30"] }, all = { ...bx, so: [1228.769, "2025-12-31"], others: "in" }; assert.deepEqual(counted(bx), all, "the front page has the listed shares only"); assert.deepEqual(counted({ ...bx, so: [1240, "2027-02-10"] }), { ...bx, so: [1240, "2027-02-10"], others: "in" }, "a newer count of all");
  const split = { ...all, so: [2457.538, "2025-12-31"] }; assert.deepEqual(counted(split), split, "as its last report left it, after a split"); const news = { t: "NWSA", cik: 1564708, others: "out" }; assert.deepEqual(counted(news), { t: "NWSA", cik: 1564708 }, "others own a part of its real estate websites"); const other = { t: "NEW", cik: 5, others: "out" }; assert.equal(counted(other), other);
});
test("a report brings a count made by hand up to date with the company's share splits", () => {
  const q = [["2025-07-01", "2025-09-30"], ["2025-10-01", "2025-12-31"], ["2026-01-01", "2026-03-31"], ["2026-04-01", "2026-06-30"]], row = (i, val, filed) => ({ start: q[i][0], end: q[i][1], val, accn: filed, form: "10-Q", filed }), on = ["2025-11-05", "2026-02-20", "2026-05-06", "2026-08-05"], of = (f) => on.map((d, i) => row(i, f * 1e6, d));
  const facts = { cik: 1381197, facts: { "us-gaap": { NetIncomeLoss: { units: { USD: of(300) } }, ProfitLoss: { units: { USD: of(1200) } }, WeightedAverageNumberOfDilutedSharesOutstanding: { units: { shares: [...[0, 1, 2].map((i) => row(i, 440e6, on[i])), row(2, 1760e6, on[3]), row(3, 1764e6, on[3])] } } } } };
  const r = record(facts, { cik: "0001381197", name: "Interactive Brokers Group, Inc.", tickers: ["IBKR"], sic: "6211" }); assert.equal(r.others, "in"); assert.deepEqual(r.so, [6785.416, "2026-03-31"]); assert.deepEqual(counted(r), r);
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
const before = () => ({ ...record(only(real("MSFT"), (r) => r.filed < NEW.filed), list()), n: "Microsoft", words: "windows", r: ["0001193125-26-323660", "2026-07-29"] }), playing = (facts, subs = list()) => { const asked = []; return Object.assign(async (url) => { asked.push(url); return url.includes("/submissions/") ? subs : url.includes("/companyfacts/") ? facts : { data: [] }; }, { asked }); };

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
test("a company that has left the exchanges leaves the list, but one that is only late with its report stays", async () => {
  const was = before(), at = async (today, subs) => { const out = await newFilings([was], { ask: playing(null, subs), today }); return [out.dropped, out.all.length]; }, seen = (tickers) => list({ tickers, filings: { recent: { form: ["10-Q"], accessionNumber: [was.r[0]], reportDate: ["2026-06-30"], filingDate: ["2026-07-29"] } } });
  assert.deepEqual(await at("2026-12-01", seen(["MSFT"])), [[], 1]); assert.deepEqual(await at("2026-11-20", seen([])), [[], 1], "no ticker, but it reported four months ago"); assert.deepEqual(await at("2026-12-10", seen([])), [["MSFT"], 0]);
  assert.deepEqual(await at("2027-08-20", seen(["MSFT"])), [[], 1], "a year late"); assert.deepEqual(await at("2027-09-10", seen(["MSFT"])), [["MSFT"], 0]);
});
const filed = (rows, over) => list({ filings: { recent: Object.fromEntries(["form", "filingDate", "items", "accessionNumber", "reportDate"].map((k, i) => [k, rows.map((r) => r[i] ?? "")])) }, ...over });      // [form, day, items, number, end of the quarter], newest first
test("a large purchase or sale since the last quarter is noted without waiting for a report, and forgotten with the next one", async () => {
  const was = before(), OLD = ["10-Q", was.r[1], "", was.r[0], "2026-06-30"], BUYS = ["8-K", "2026-08-03", "2.01,9.01"], go = async (r, rows, facts = null) => (await newFilings([r], { ask: playing(facts, filed(rows)), today: "2026-10-29" })).all[0]; assert.deepEqual([was.e.at(-1), was.so[1] < "2026-08-03", was.deal], ["2026-06-30", true, undefined]);
  assert.equal(await go(was, [["8-K", "2026-08-03", "2.02,9.01"], OLD, ["8-K", "2026-06-12", "2.01,9.01"]]), was, "before the quarter ended"); const now = await go(was, [["8-K", "2026-08-20", "8.01"], BUYS, OLD]); assert.deepEqual(now, { ...was, deal: ["2026-08-03"] }); assert.equal(await go(now, [["8-K/A", "2026-10-09", "2.01,9.01"], BUYS, OLD]), now, "nothing new"); assert.deepEqual(await go(now, [OLD]), was);
  const NEXT = ["10-Q", NEW.filed, "", NEW.id, "2026-09-30"], next = await go(now, [NEXT, BUYS, OLD], real("MSFT")); assert.equal(next.e.at(-1), "2026-09-30"); assert.equal(next.deal, undefined); assert.deepEqual((await go(now, [NEXT, ["8-K", "2026-10-05", "2.01,9.01"], BUYS, OLD], real("MSFT"))).deal, ["2026-10-05"], "after that quarter");
});
test("a purchase that new shares may have paid for is marked: shares registered for a merger, or given out with it", () => {
  const was = before(), deal = (...rows) => record(only(real("MSFT"), (r) => r.filed < NEW.filed), filed(rows)).deal, OLD = ["10-Q", was.r[1], "", was.r[0], "2026-06-30"], BUYS = ["8-K", "2026-08-03", "2.01,9.01"];
  assert.deepEqual(deal(BUYS, OLD), ["2026-08-03"]); assert.deepEqual(deal(BUYS, OLD, ["425", "2026-05-01"], ["S-4", "2026-03-10"]), ["2026-08-03", 1]); assert.deepEqual(deal(["8-K", "2026-08-03", "1.01,2.01,3.02,9.01"], OLD), ["2026-08-03", 1]); assert.deepEqual(deal(BUYS, OLD, ["S-4", "2025-03-10"]), ["2026-08-03"], "too long ago");
  assert.deepEqual(deal(BUYS, OLD, ["8-K", "2026-05-04", "2.01,9.01"], ["S-4", "2026-03-10"]), ["2026-08-03"], "they were for the one before"); assert.deepEqual(deal(["8-K", "2026-07-06", "2.01,3.02"], OLD), ["2026-07-06"], "and are in the count of July 23"); assert.deepEqual(deal(["8-K", "2026-07-27", "2.01,3.02", "", "2026-07-22"], OLD), ["2026-07-27"], "so are these: Vistra, October 2026, told the SEC six days after the purchase"); assert.deepEqual(deal(["8-K", "2026-07-27", "2.01", "", "2026-07-22"], OLD, ["S-4", "2026-05-10"]), ["2026-07-27"]); assert.deepEqual(deal(["8-K", "2026-08-20", "2.01"], OLD, ["8-K", "2026-07-06", "2.01,3.02"]), ["2026-08-20"], "and those of the purchase before this one"); assert.deepEqual(deal(["S-4", "2026-09-10"], BUYS, OLD), ["2026-08-03"], "for the next one");
});
test("a company that was bought leaves the list once it no longer trades", async () => {      // Kenvue, bought by Kimberly-Clark on November 2, 2026
  const was = before(), OLD = ["10-Q", "2026-10-30", "", was.r[0], "2026-06-30"], LEAVES = ["8-K", "2026-11-02", "1.02,2.01,3.01,3.03,5.01,5.02,5.03,8.01,9.01"], ENDS = ["15-12G", "2026-11-12"], day = "2026-12-24", go = async (market, ...rows) => (await newFilings([was], { ask: playing(null, filed(rows)), today: "2026-12-27", market })).dropped, none = { day, prices: {} };
  assert.deepEqual(await go(none, ENDS, ["25-NSE", "2026-11-02"], LEAVES, OLD), ["MSFT"]); assert.deepEqual(await go(none, LEAVES, OLD), ["MSFT"]); assert.deepEqual(await go(none, ENDS, OLD), ["MSFT"]); assert.deepEqual(await go({ day, prices: { MSFT: [20.1, "2026-11-02"] } }, LEAVES, OLD), ["MSFT"], "its last day");
  assert.deepEqual(await go({ day, prices: { MSFT: 4.96 } }, ENDS, LEAVES, OLD), [], "NovaGold, December 2026: the same shares, of a new parent company"); assert.deepEqual(await go({ day, prices: { MSFT: [4.96, "2026-11-20"] } }, ENDS, LEAVES, OLD), []); assert.deepEqual(await go({ day: "2026-11-05", prices: {} }, LEAVES, OLD), [], "too early to tell"); assert.deepEqual(await go(undefined, ENDS, LEAVES, OLD), [], "no share prices");
  assert.deepEqual(await go(none, OLD), [], "only rarely traded"); assert.deepEqual(await go(none, ["8-K", "2026-11-02", "3.01"], OLD), [], "a warning from the exchange"); assert.deepEqual(await go(none, ["25-NSE", "2026-11-09"], OLD), [], "Apple, November 2026: a bond left the exchange"); assert.deepEqual(await go(none, OLD, ["15-12G", "2026-09-01"]), [], "it went on reporting");
  const add = async (market) => (await newcomers([was], { ask: playing(real("COST"), { ...COSTCO, filings: filed([["8-K", "2026-12-17", "2.01,3.01,5.01"], ["10-Q", "2026-12-16", "", "0000909832-26-000185", "2026-11-22"]]).filings }), today: "2026-12-27", filers: [filer(909832, 9e10)], market })).added; assert.deepEqual(await add({ day, prices: { COST: 900 } }), ["COST"]); assert.deepEqual(await add(none), [], "nor does it come back");
});
test("a new ticker or name is taken over, and the old ticker still finds the company", async () => {
  const was = before(), other = { ...was, t: "TAKEN", cik: 5 }, seen = (over) => list({ filings: { recent: { form: ["10-Q"], accessionNumber: [was.r[0]], reportDate: ["2026-06-30"], filingDate: ["2026-07-29"] } }, ...over }), go = async (subs) => { const out = await newFilings([was, other], { ask: async (url) => (url.endsWith("0000789019.json") ? subs : null), today: "2026-08-01" }); return { ...out.all[0], renamed: out.renamed }; };
  let r = await go(seen({ tickers: ["MCRO"], name: "MICRO WORLD INC" })); assert.deepEqual([r.t, r.n, r.renamed], ["MCRO", "Micro World", ["MSFT → MCRO"]]); assert.ok(r.words.split(" ").includes("msft")); assert.equal(r.v, was.v);
  r = await go(seen({ tickers: ["TAKEN"] })); assert.equal(r.t, "MSFT", "never two companies under one ticker"); r = await go(seen({ tickers: ["MSFT-PA", "MSFT"] })); assert.deepEqual([r.t, r.n, r.renamed], ["MSFT", "Microsoft", []]);
});
test("a company's share price and splits follow it to its new ticker, so that a split on the same day is noticed", async () => {      // many companies take a new ticker and turn their shares into fewer at once
  const was = before(), market = { day: "2026-07-31", prices: { MSFT: 0.42, COST: 900 }, splits: { MSFT: [["2026-07-30", null]], COST: [["2026-07-01", 2]] }, watch: { MSFT: ["2026-07-30", 0.1] } }, go = async (tickers, prices = market) => (await newFilings([was], { ask: playing(null, list({ tickers, filings: { recent: { form: ["10-Q"], accessionNumber: [was.r[0]], reportDate: ["2026-06-30"], filingDate: ["2026-07-29"] } } })), today: "2026-08-01", market: prices })).market;
  assert.deepEqual(await go(["MCRO"]), { day: "2026-07-31", prices: { COST: 900, MCRO: 0.42 }, splits: { COST: [["2026-07-01", 2]], MCRO: [["2026-07-30", null]] }, watch: { MCRO: ["2026-07-30", 0.1] } }); assert.equal(await go(["MSFT"]), market, "nothing changed"); assert.deepEqual(await go(["MCRO"], { day: "2026-07-31", prices: { COST: 900 } }), { day: "2026-07-31", prices: { COST: 900 } }); assert.equal(await go(["MCRO"], null), null, "without share prices");
});
test("a former name is added to the search words, once", async () => {
  const was = { ...before(), t: "MCRO" }, subs = list({ tickers: ["MCRO"], name: "MICRO WORLD INC", formerNames: [{ name: "MICROSOFT CORP", from: "1986-03-13T05:00:00.000Z", to: "2026-07-30T04:00:00.000Z" }], filings: { recent: { form: ["10-Q"], accessionNumber: [was.r[0]], reportDate: ["2026-06-30"], filingDate: ["2026-07-29"] } } }), go = async (r) => (await newFilings([r], { ask: async (url) => (url.includes("/submissions/") ? subs : null), today: "2026-08-01" })).all[0];
  const once = await go(was); assert.deepEqual([once.n, once.words], ["Micro World", "windows microsoft"]); assert.deepEqual((await go(once)).words, "windows microsoft"); assert.equal(record(real("MSFT"), subs, null, "2026-08-01").words.split(" ").at(-1), "microsoft", "also when it is new on the list");
});

const COSTCO = { cik: "0000909832", name: "COSTCO WHOLESALE CORP /NEW", tickers: ["COST"], exchanges: ["Nasdaq"], sic: "5331", filings: { recent: { form: ["10-Q"], accessionNumber: ["0000909832-26-000185"], reportDate: ["2026-11-22"], filingDate: ["2026-12-16"] } } }, filer = (cik, val) => ({ cik, val });
test("a company that is new on an exchange joins the list at the end", async () => {
  const was = before(), ask = playing(real("COST"), COSTCO), out = await newcomers([was], { ask, today: "2026-12-27", filers: [filer(909832, 9e10), filer(909832, 8e10), filer(789019, 6e11), filer(1, 1e6)] }); assert.deepEqual(out.added, ["COST"]); assert.equal(out.all[0], was); const c = out.all[1]; assert.deepEqual([c.t, c.n, c.cik, c.r], ["COST", "Costco", 909832, ["0000909832-26-000185", "2026-12-16"]]); assert.ok(c.v.rev.length > 20);
  assert.equal(ask.asked.length, 2, "asks once about a new company, and never about one on the list or a tiny one");
});
test("what is not a company on a large exchange that reports every quarter stays out", async () => {
  const go = async (over, facts = real("COST"), today = "2026-12-27") => (await newcomers([before()], { ask: playing(facts, { ...COSTCO, ...over }), today, filers: [filer(909832, 9e10)] })).added; assert.deepEqual(await go({}), ["COST"]);
  assert.deepEqual(await go({ exchanges: ["OTC"] }), []); assert.deepEqual(await go({ exchanges: [], tickers: [] }), []); assert.deepEqual(await go({ tickers: ["COST-PA"] }), []); assert.deepEqual(await go({ sic: "6770" }), []); assert.deepEqual(await go({ filings: { recent: { form: ["20-F"], accessionNumber: ["1"], reportDate: ["2026-11-22"], filingDate: ["2026-12-16"] } } }), []); assert.deepEqual(await go({}, real("COST"), "2027-08-01"), []); assert.deepEqual(await go({}, null), []);
});
test("a company that moves to a new SEC number keeps its place and its history, also at the next report", async () => {      // Exxon's move of 2026, played as if nobody had written its new number down
  const old = real("XOM"), fresh = { ...real("XOMNEW"), cik: 77 }, subs = { cik: "0000000077", name: "ExxonMobil Holdings Corporation", tickers: ["XOM"], exchanges: ["NYSE"], sic: "2911", filings: { recent: { form: ["10-Q"], accessionNumber: ["0002115436-26-000020"], reportDate: ["2026-09-30"], filingDate: ["2026-11-02"] } } };
  const was = { ...record(old, { cik: "0000034088", name: "EXXON MOBIL CORP", tickers: ["XOM"], sic: "2911", filings: { recent: { form: ["10-Q"], accessionNumber: ["0000034088-26-000067"], reportDate: ["2026-03-31"], filingDate: ["2026-05-04"] } } }), words: "exxon mobil" }, ask = async (url) => (url.includes("/submissions/") ? subs : url.includes("0000034088") ? old : url.includes("0000000077") ? fresh : { data: [] });
  const out = await newcomers([was], { ask, today: "2026-12-27", filers: [filer(77, 4e11)] }); assert.deepEqual([out.moved, out.added, out.all.length], [["XOM"], [], 1]); const now = out.all[0]; assert.deepEqual([now.t, now.cik, now.from, now.words], ["XOM", 77, 34088, "exxon mobil"]); assert.equal(now.v.rev.at(-1), 113164); assert.ok(now.e.length > 24);
  const next = await newFilings([{ ...now, r: ["older", "2026-08-01"] }], { ask, today: "2026-11-03" }); assert.deepEqual(next.changed, ["XOM"]); assert.equal(next.all[0].e.length, now.e.length); assert.equal(next.all[0].from, 34088);
  const none = await newcomers([{ ...was, r: ["later", "2026-11-05"] }], { ask, today: "2026-12-27", filers: [filer(77, 4e11)] }); assert.deepEqual([none.moved, none.added], [[], []], "not when the number on the list has the newer report");
});

// ---- building everything from SEC files that are already there, in a copy of the program ----
const building = (companies) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "build-")), put = (f, x) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), typeof x === "string" ? x : zlib.gzipSync(JSON.stringify(x))); };
  try {
    fs.cpSync(new URL("../update", import.meta.url), path.join(dir, "update"), { recursive: true }); put("sec/pick.json", '{"float":{}}'); put("site/data/index.json", "what was there"); fs.mkdirSync(path.join(dir, "sec/facts"), { recursive: true });
    for (const [subs, facts] of companies) { put(`sec/subs/${+subs.cik}.json.gz`, subs); if (facts) put(`sec/facts/${+subs.cik}.json.gz`, facts); }
    const run = spawnSync(process.execPath, [path.join(dir, "update/update.mjs"), "--from", path.join(dir, "sec")], { encoding: "utf8" }), at = path.join(dir, "site/data"); return { run, files: Object.fromEntries(fs.readdirSync(at).map((f) => [f, fs.readFileSync(path.join(at, f), "utf8")])) };
  } finally { fs.rmSync(dir, { recursive: true }); }
};
test("the figures can be built from SEC files that are already there, the largest company first", () => {
  const BUYS = filed([["8-K", "2026-11-16", "2.01,9.01"], ["10-Q", NEW.filed, "", NEW.id, "2026-09-30"], ["S-4", "2026-08-03"]]), { run, files } = building([[COSTCO, real("COST")], [BUYS, real("MSFT")]]); assert.deepEqual([run.stderr, run.status], ["", 0]); const all = unpack(files); assert.deepEqual(all[0].deal, ["2026-11-16", 1]); assert.deepEqual(all.map((r) => [r.t, r.n]), [["MSFT", "Microsoft"], ["COST", "Costco"]]); assert.equal(all[0].v.rev.at(-1), 92279); assert.ok(JSON.parse(files["start.json"]).companies.MSFT);
});
test("when nothing can be read from them, what was there stays", () => { const { run, files } = building([[COSTCO, { cik: 909832, facts: {} }]]); assert.equal(run.status, 1); assert.match(run.stderr, /nothing was changed/); assert.deepEqual(files, { "index.json": "what was there" }); });
