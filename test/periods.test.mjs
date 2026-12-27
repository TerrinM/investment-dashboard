import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import zlib from "node:zlib";
import { extract } from "../update/extract.mjs"; import { timeline, months, covers, describe } from "../site/periods.js"; import { METRICS, STATEMENTS, valuation, yearOn, restated } from "../site/metrics.js"; import { usd, axisUsd, pct, change, dollars, times, table } from "../site/format.js";
const cache = {}, real = (t, n) => (cache[t] ??= { n, t, ...extract(JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(`./fixtures/${t}.json.gz`, import.meta.url))))) });
const MSFT = real("MSFT", "Microsoft"), AAPL = real("AAPL", "Apple"), NVDA = real("NVDA", "Nvidia"), three = [MSFT, AAPL, NVDA];
const val = (id, r, tl, slot) => { const w = tl.window(r, slot); return w && METRICS.find((m) => m.id === id).of(r, w); }, r0 = (x) => Math.round(x);
// a made-up company with n quarters of revenue 1, 2, 3 ... starting at a calendar slot
const made = (n, s0, count, f0 = s0) => { const end = (s) => new Date(Date.UTC(Math.floor(s / 4), (s % 4) * 3 + 3, 0)).toISOString().slice(0, 10); return { n, t: n, s0, f0, y: { eps: {} }, e: Array.from({ length: count }, (_, i) => end(s0 + i)), v: { rev: Array.from({ length: count }, (_, i) => i + 1), ni: Array.from({ length: count }, () => 1) } }; };
const Q3_26 = 2026 * 4 + 2;

test("quarterly view covers the last twenty quarters and opens on the latest", () => {
  const tl = timeline(three, "q"); assert.equal(tl.slots.length, 20); assert.equal(tl.slots.at(-1), Q3_26); assert.equal(tl.now, 19); assert.equal(tl.name(Q3_26), "Jul–Sep 2026"); assert.equal(r0(val("rev", MSFT, tl, Q3_26)), 92279);
});
test("annual view is the last twelve months, then the twelve before that", () => {
  const tl = timeline(three, "a"); assert.equal(tl.slots.length, 5); assert.equal(tl.name(tl.slots.at(-1)), "Year to Sep 2026"); assert.equal(r0(val("rev", MSFT, tl, tl.slots.at(-1))), 81273 + 82886 + 90007 + 92279);
});
test("annual view on each company's own fiscal year matches its annual report", () => {
  const tl = timeline(three, "a", true); assert.equal(tl.name(2025), "Fiscal 2025");
  assert.deepEqual([r0(val("rev", MSFT, tl, 2025)), val("eps", MSFT, tl, 2025)], [281724, 13.64]); assert.deepEqual([r0(val("rev", AAPL, tl, 2025)), val("eps", AAPL, tl, 2025)], [416161, 7.46]); assert.deepEqual([r0(val("rev", NVDA, tl, 2025)), val("eps", NVDA, tl, 2025)], [130497, 2.94]);
});
test("year to date runs from January to the latest quarter, every year", () => {
  const tl = timeline(three, "y"); assert.equal(tl.name(tl.slots.at(-1)), "Jan–Sep 2026"); assert.equal(tl.name(tl.slots[0]), "Jan–Sep 2022"); assert.equal(r0(val("rev", MSFT, tl, tl.slots.at(-1))), 82886 + 90007 + 92279);
});
test("fiscal year to date covers as many quarters as the company has reported", () => {
  const tl = timeline([MSFT], "y", true); assert.equal(tl.slots.at(-1), 2027); assert.deepEqual(tl.window(MSFT, 2027).length, 1); assert.deepEqual(tl.window(MSFT, 2026).length, 1); assert.equal(tl.name(2027), "Fiscal 2027 so far");
});
test("one early reporter extends the chart but does not change the headline quarter", () => {
  const early = made("Early", 2020 * 4, 28), a = made("A", 2020 * 4, 27), b = made("B", 2020 * 4, 27), tl = timeline([early, a, b], "q");
  assert.equal(tl.slots.at(-1), 2026 * 4 + 3); assert.equal(tl.slots[tl.now], Q3_26); assert.equal(tl.window(a, 2026 * 4 + 3), null);
});
test("annual and year to date wait until every company has reported", () => {
  const early = made("Early", 2020 * 4, 28), a = made("A", 2020 * 4, 27); assert.equal(timeline([early, a], "a").slots.at(-1), Q3_26); assert.equal(timeline([early, a], "y").slots.at(-1), Q3_26);
});
test("a company that stopped reporting does not hold the others back", () => {
  const gone = made("Gone", 2020 * 4, 20), a = made("A", 2020 * 4, 27), tl = timeline([gone, a], "a"); assert.equal(tl.slots.at(-1), Q3_26); assert.equal(tl.window(gone, Q3_26), null);
});
test("a young company shows only the periods it has", () => {
  const young = made("Young", 2025 * 4, 7), tl = timeline([young], "q"); assert.equal(tl.slots.length, 7); assert.equal(timeline([young], "a").slots.length, 1);
});
test("months are named from the date the quarter really ended", () => { assert.equal(months("2026-10-25", 3), "Aug–Oct 2026"); assert.equal(months("2026-01-25", 3), "Nov 2025–Jan 2026"); assert.equal(months("2024-10-02", 3), "Jul–Sep 2024"); assert.equal(months("2026-10-25", 9), "Feb–Oct 2026"); });

test("growth compares with the same months a year earlier", () => { const tl = timeline(three, "q"); assert.equal(val("g", MSFT, tl, Q3_26).toFixed(1), ((92279 / 77673 - 1) * 100).toFixed(1)); });
test("growth from a loss or from nothing is left out", () => { const r = made("Loss", 2020 * 4, 27); r.v.eps = r.v.rev.map((_, i) => (i < 23 ? -1 : 1)); assert.equal(val("epsg", r, timeline([r], "q"), Q3_26), null); });
test("a percentage of next to nothing says nothing and is left out", () => {      // Lucid before its first cars: an operating margin of −9,979,575%. Kailera Therapeutics had 1,000 shares before it went public
  const r = made("New", 2020 * 4, 27), at = () => ["g", "om", "sh"].map((id) => val(id, r, timeline([r], "q"), Q3_26)), last = (rev, oi, sh) => { for (const [k, x] of [["rev", rev], ["oi", oi], ["sh", sh]]) r.v[k] = r.e.map((_, i) => (i === 26 ? x : 1)); };
  last(100, -10000, 100); assert.deepEqual(at(), [9900, -10000, 9900], "a hundredfold is the most"); last(101, -10101, 101); assert.deepEqual(at(), [null, null, null]); r.ly = { 2025: [101, 1] }; assert.equal(val("g", r, timeline([r], "a", true), 2025), null, "the company's own pair");
  r.v.rev = r.e.map(() => 0.25); r.v.sh = r.e.map(() => 10); assert.equal(valuation(r, 100).ps, 1000); assert.equal(valuation(r, 100.1).ps, null, "a thousand times the sales");
});
test("quarters that add up to nothing are nothing, not a hair more", () => {      // Manitowoc, January to September 2025. For a computer 0.1 + 0.2 − 0.3 is 0.00000000000000006, and from there earnings had grown by 1,873,497,444,986,126,300%
  const r = made("Even", 2020 * 4, 27); r.v.eps = r.e.map((_, i) => [0.1, 0.2, -0.3, 0][i % 4]); r.v.sh = r.e.map(() => 10); const tl = timeline([r], "y"); assert.equal(val("eps", r, tl, tl.slots.at(-1)), 0); assert.equal(valuation(r, 50).pe, null);
});
test("a period with a missing quarter has no total", () => { const r = made("Gap", 2020 * 4, 27); r.v.rev[25] = null; assert.equal(val("rev", r, timeline([r], "a"), Q3_26), null); });
test("a fiscal year uses the figure in the annual report when the quarters do not add up to it", () => {
  const r = made("Restated", 2020 * 4, 27); r.y.rev = { 2024: 500 }; assert.equal(val("rev", r, timeline([r], "a", true), 2024), 500); assert.equal(val("rev", r, timeline([r], "a", true), 2025), 21 + 22 + 23 + 24);
});
test("shared-out quarters are marked, whole totals are not", () => { const m = METRICS.find((x) => x.id === "fcf"), r = made("Est", 2020 * 4, 27); r.est = { cx: [10, 11, 12] }; assert.equal(m.rough(r, [11]), true); assert.equal(m.rough(r, [13]), false); assert.equal(m.rough(r, [10, 11, 12, 13]), false); assert.equal(m.rough(r, [12, 13, 14, 15]), true); });
test("cash minus debt is unknown when the debt is", () => {
  const m = METRICS.find((x) => x.id === "net"), r = made("Owes", 2020 * 4, 27), put = (k, x) => (r.v[k] = r.v.rev.map(() => x)); put("cash", 100); put("eq", 50); assert.equal(m.of(r, [26]), null); put("debt", 30); assert.equal(m.of(r, [26]), 70);
});
test("free cash flow is operating cash minus capital spending", () => { assert.equal(r0(val("fcf", MSFT, timeline(three, "q"), Q3_26)), 58000 - 39367 + 0); });
test("valuation uses today's price and the last twelve months", () => {
  const v = valuation(NVDA, 141.83); assert.equal(v.pe.toFixed(1), "15.2"); assert.equal(v.ps.toFixed(1), "9.4"); assert.equal(v.fcfy.toFixed(1), "4.4"); assert.equal(r0(v.net / 100) / 10, 65.4); assert.ok(Math.abs(v.cap / 1e6 - 3.4) < 0.01);
  assert.equal(valuation(NVDA, null).pe, null); assert.equal(r0(valuation(NVDA, null).om), 66);
});
test("a split after the last report counts in the value figures, and one before it is in the report already", () => {
  const r = { ...NVDA, r: ["report", "2026-12-09"] }, plain = valuation(r, 141.83), same = (v) => { for (const k of ["cap", "pe", "ps", "fcfy"]) assert.ok(Math.abs(v[k] / plain[k] - 1) < 1e-9, `${k}: ${v[k]} for ${plain[k]}`); };
  same(valuation(r, 14.183, [["2026-12-21", 10]])); same(valuation(r, 141.83, [["2026-12-09", 10]])); same(valuation(r, 283.66, [["2026-12-08", 3], ["2026-12-15", 0.1], ["2026-12-21", 5]])); same(valuation(r, 141.83, []));
});
test("when a part of the company has left, the market value stays, and what sets the price against its last report is left out", () => {      // Corteva: its seed business left on October 1, 2026, and the report for the months to September still has it
  const r = { ...NVDA, r: ["report", "2026-12-09"] }, plain = valuation(r, 20), v = valuation(r, 20, [["2026-11-02", 0]]); assert.equal(r.e.at(-1), "2026-10-25"); assert.ok(plain.pe && plain.ps && plain.fcfy); assert.equal(v.cap, plain.cap); assert.deepEqual([v.pe, v.ps, v.fcfy], [null, null, null]); assert.equal(v.om, plain.om);
  assert.deepEqual(valuation(r, 20, [["2026-10-20", 0]]), plain, "it left before the quarter ended");
});
test("while nobody can tell whether shares were split, the figures that need the price are left out", () => {
  const r = { ...NVDA, r: ["report", "2026-12-09"] }, v = valuation(r, 14.18, [["2026-12-01", null]]); assert.deepEqual([v.cap, v.pe, v.ps, v.fcfy, v.rough], [null, null, null, null, []]); assert.equal(v.net, valuation(r, 14.18).net); assert.ok(valuation(r, 14.18, [["2026-10-20", null]]).cap);
});
test("a large purchase after the shares were counted makes the market value an estimate, and if new shares may have paid for it, unknown", () => {      // Kimberly-Clark: 332.614 million shares on October 29, 2026, and 281.1 million more for Kenvue on November 2
  const r = made("Buys", 2020 * 4, 27), all = (x) => r.v.rev.map(() => x); assert.equal(r.e.at(-1), "2026-09-30"); Object.assign(r.v, { sh: all(333.7), ni: all(500), eps: all(1.5), ocf: all(700), cx: all(200) }); r.so = [332.614, "2026-10-29"]; const plain = valuation(r, 103.36); assert.deepEqual(plain.rough, []); assert.ok(plain.ps && plain.fcfy);
  r.deal = ["2026-11-02"]; let v = valuation(r, 103.36); assert.equal(v.cap, plain.cap); assert.deepEqual(v.rough, ["cap", "ps", "fcfy"]); r.deal = ["2026-11-02", 1]; v = valuation(r, 103.36); assert.deepEqual([v.cap, v.ps, v.fcfy], [null, null, null]); assert.equal(v.pe, plain.pe);
  r.deal = ["2026-10-05", 1]; v = valuation(r, 103.36); assert.equal(v.cap, plain.cap, "counted again since"); assert.deepEqual(v.rough, ["ps", "fcfy"], "but nothing it bought is in the last report");
  r.deal = ["2026-11-02", 1]; r.so = [613.7, "2026-11-02"]; v = valuation(r, 103.36); assert.equal(Math.round(v.cap), 63432); assert.deepEqual([v.ps, v.fcfy, v.rough], [null, null, []], "the price of both companies, and the sales of one"); assert.equal(v.pe, plain.pe); r.so = [613.7, "2026-11-02", 1]; assert.deepEqual(valuation(r, 103.36).rough, ["cap"], "how many new shares there are was worked out from the news");
});
test("owners whose shares aren't listed count in the market value, and where their number isn't known there is none", () => {      // Interactive Brokers: its average and its profit cover the listed quarter only
  const r = made("Owners", 2020 * 4, 27), all = (x) => r.v.rev.map(() => x); Object.assign(r.v, { rev: all(500), sh: all(100), ni: all(25), eps: all(0.25), ocf: all(120), cx: all(20) }); r.others = "out";
  let v = valuation(r, 50); assert.deepEqual([v.cap, v.ps, v.fcfy, v.pe, v.rough], [null, null, null, 50, []]); r.others = "in"; r.so = [400, "2026-10-29"]; r.deal = ["2026-10-20"];
  v = valuation(r, 50); assert.deepEqual([v.cap, v.waits, v.ps, v.fcfy, v.pe], [20000, null, 10, 2, 50], "four times the average is no sign of new shares"); delete r.v.eps; assert.equal(valuation(r, 50).pe, null, "the profit is that of the listed shares only");
});
test("cash minus debt is left out for banks, whose cash belongs to depositors", () => {
  const bank = { ...NVDA, bank: true }, net = METRICS.find((m) => m.id === "net"), z = NVDA.e.length - 1; assert.equal(valuation(bank, 100).net, null); assert.equal(net.of(bank, [z - 1, z]), null); assert.notEqual(net.of(NVDA, [z - 1, z]), null);
});
test("a listed share that stands for several ordinary ones is valued as such", () => {      // BeOne: one on Nasdaq is 13 ordinary shares, and its reports count ordinary shares
  const plain = valuation(NVDA, 141.83), v = valuation({ ...NVDA, ads: 13 }, 1843.79); for (const k of ["cap", "pe", "ps", "fcfy"]) assert.ok(Math.abs(v[k] / plain[k] - 1) < 1e-9, k);
});
test("without earnings per share, price to earnings is market value divided by net income", () => {      // as for Visa and Berkshire Hathaway, which file earnings per share only for each kind of share
  const r = made("Kinds", 2020 * 4, 27), all = (x) => r.v.rev.map(() => x); r.so = [10, "2026-10-20"]; r.v.ni = all(25); assert.equal(valuation(r, 50).cap, 500); assert.equal(valuation(r, 50).pe, 5); r.v.ni = all(-25); assert.equal(valuation(r, 50).pe, null); r.v.ni = all(25); r.v.eps = all(-1); assert.equal(valuation(r, 50).pe, null, "its own figure says loss");
});
test("a market value worked out from an older share count is an estimate", () => {
  const r = made("Counted", 2020 * 4, 27), last = r.e.at(-1); r.v.ni = r.v.rev.map(() => 25); r.so = [10, last]; assert.deepEqual(valuation(r, 50).rough, []); r.so = [10, "2026-04-17"]; assert.ok(last > "2026-04-17"); assert.deepEqual(valuation(r, 50).rough, ["cap", "ps", "fcfy", "pe"]); r.v.eps = r.v.rev.map(() => 2); assert.deepEqual(valuation(r, 50).rough, ["cap", "ps", "fcfy"], "price to earnings doesn't need the count"); assert.deepEqual(valuation(r, null).rough, []); delete r.so; r.v.sh = r.v.rev.map(() => 10); assert.deepEqual(valuation(r, 50).rough, []);
});
test("a loss has no price to earnings ratio", () => { const r = made("Loss", 2020 * 4, 27); r.v.eps = r.v.rev.map(() => -1); r.v.sh = r.v.rev.map(() => 10); assert.equal(valuation(r, 50).pe, null); });

test("money is written the way people read it", () => {
  for (const [v, s] of [[92279, "$92.3B"], [113900, "$114B"], [3471000, "$3.47T"], [850.4, "$850M"], [4.52, "$4.5M"], [-1250, "−$1.3B"], [0, "$0"], [99960, "$100B"], [999.7, "$1.0B"], [null, "–"]]) assert.equal(usd(v), s);
  assert.equal(axisUsd(50000), "$50B"); assert.equal(axisUsd(2500), "$2.5B"); assert.equal(axisUsd(-200), "−$200M"); assert.equal(axisUsd(0), "$0");
  assert.equal(pct(49.8), "50%"); assert.equal(pct(2.34, 1), "2.3%"); assert.equal(change(102.7), "+103%"); assert.equal(change(-3.2), "−3%"); assert.equal(change(0.2), "0%"); assert.equal(dollars(4.92), "$4.92"); assert.equal(dollars(-0.076), "−$0.08"); assert.equal(times(24.42), "24.4×"); assert.equal(times(null), "–");
});
test("large figures have commas, and the minus sign comes before the dollar sign, on the axis too", () => {
  assert.equal(pct(3091.2), "3,091%"); assert.equal(pct(-12500), "−12,500%"); assert.equal(change(1466.4), "+1,466%"); assert.equal(change(-1000.2), "−1,000%"); assert.equal(dollars(1234.5), "$1,234.50"); assert.equal(dollars(-6177), "−$6,177.00"); assert.equal(times(1520.34), "1,520.3×");
  const axis = (id, v) => METRICS.find((m) => m.id === id).axis(v); assert.equal(axis("eps", -1000), "−$1,000"); assert.equal(axis("eps", -1), "−$1"); assert.equal(axis("eps", 0.5), "$0.50"); assert.equal(axis("eps", -2.5), "−$2.50"); assert.equal(axis("eps", 0), "$0");
  assert.equal(axis("g", 7500), "+7,500%"); assert.equal(axis("gm", 5000), "5,000%"); assert.equal(axis("rev", 1200000), "$1.2T");
});

const COST = real("COST", "Costco");
test("the heading says whose months differ", () => {
  const tl = timeline(three, "q"); assert.deepEqual(describe(three, tl, Q3_26), { title: "Jul–Sep 2026", note: "Latest quarter. Nvidia’s is Aug–Oct 2026." });
  assert.deepEqual(describe(three, tl, Q3_26 - 4), { title: "Jul–Sep 2025", note: "Nvidia’s is Aug–Oct 2025." });
  const y = timeline(three, "a"); assert.deepEqual(describe(three, y, Q3_26), { title: "Year to Sep 2026", note: "Latest year. Nvidia’s is the year to Oct 2026." });
});
test("one company on its own is headed by its own months", () => { const tl = timeline([NVDA], "q"); assert.deepEqual(describe([NVDA], tl, Q3_26), { title: "Aug–Oct 2026", note: "Latest quarter." }); });
test("fiscal years say when each one ended", () => { const tl = timeline(three, "a", true); assert.equal(describe(three, tl, 2026).title, "Fiscal 2026"); assert.equal(describe(three, tl, 2026).note, "Latest year. Microsoft’s ended Jun 2026, Apple’s Sep 2026 and Nvidia’s Jan 2026."); });
test("the heading names a company with no figures yet, or none that far back", () => {
  const a = made("Acme", 2020 * 4, 28), b = made("Bolt", 2020 * 4, 28), c = made("Cogs", 2025 * 4, 7), tl = timeline([a, b, c], "q");
  assert.equal(describe([a, b, c], tl, 2026 * 4 + 3).note, "Latest quarter. No figures yet for Cogs."); assert.equal(describe([a, b, c], tl, 2024 * 4).note, "No figures this far back for Cogs.");
});
test("a sixteen-week quarter is named by the months it really covers", () => { const i = COST.e.indexOf("2025-08-31"); assert.equal(covers(COST, [i]), "May–Aug 2025"); });
test("statement lines carry the figures the company filed", () => {
  const w = timeline([MSFT], "a", true).window(MSFT, 2025), get = (s, n) => STATEMENTS.find((x) => x.id === s).lines.find((l) => l.name === n).of(MSFT, w);
  assert.equal(r0(get("income", "Net income")), 101832); assert.equal(r0(get("income", "Income tax")), 21795); assert.equal(r0(get("balance", "Total assets")), 619003); assert.equal(r0(get("cash", "Cash from operations")), 136162); assert.equal(r0(get("balance", "Shareholders’ equity")), 343479);
});
test("statement figures are printed the way annual reports print them", () => { assert.deepEqual([92279.4, -1250, 0, null, 4.52].map(table), ["92,279", "(1,250)", "0", "–", "4.5"]); });

test("a fiscal year known only from the annual report still counts, a year with nothing does not", () => {      // the four quarters were never filed
  const r = made("Yearly", 2020 * 4, 27); for (let i = 4; i < 12; i++) r.v.rev[i] = r.v.ni[i] = null; r.y.rev = { 2022: 400 }; const tl = timeline([r], "a", true);
  assert.deepEqual(tl.window(r, 2022), [8, 9, 10, 11]); assert.equal(val("rev", r, tl, 2022), 400); assert.equal(tl.window(r, 2021), null); assert.equal(tl.slots[0], 2022);
  assert.equal(timeline([r], "a").window(r, 2022 * 4 + 2), null);      // Oct 2021 to Sep 2022: no quarter was filed
});
test("a year with a quarter missing is explained", () => {
  const a = made("Acme", 2020 * 4, 27), b = made("Bolt", 2020 * 4, 27); b.v.rev[17] = b.v.ni[17] = null; const tl = timeline([a, b], "a");
  assert.equal(describe([a, b], tl, 2024 * 4 + 2).note, "Some figures are missing for Bolt."); b.v.rev.fill(null, 0, 17); b.v.ni.fill(null, 0, 17); assert.equal(describe([a, b], tl, 2024 * 4 + 2).note, "No figures this far back for Bolt.");
});
test("share count is compared with a year earlier", () => { const { say } = METRICS.find((m) => m.id === "sh"); assert.deepEqual([25.34, -0.64, 999.4, 4837.8].map(say), ["+25.3%", "−0.6%", "+999.4%", "+4,838%"]); const r = made("Buys", 2020 * 4, 27); r.v.sh = r.v.rev.map((_, i) => (i < 23 ? 1000 : 975)); assert.equal(METRICS.find((m) => m.id === "sh").of(r, [26]).toFixed(6), "-2.500000"); assert.equal(METRICS.find((m) => m.id === "sh").say(-2.5), "−2.5%"); assert.equal(METRICS.find((m) => m.id === "sh").of(r, [2]), null); });

test("a figure is compared with the same period a year earlier, in words", () => {
  const of = (id, r, w) => yearOn(METRICS.find((m) => m.id === id), r, w), i = MSFT.e.indexOf("2026-09-30"); assert.equal(of("rev", MSFT, [i]), "+19% from a year earlier");
  assert.equal(of("om", MSFT, [i]), "+1 point from a year earlier");      // 45,915 of 92,279 against 37,961 of 77,673
  const r = made("Turn", 2020 * 4, 27), set = (k, a, b) => (r.v[k] = r.v.rev.map((_, j) => (j < 23 ? a : b))); set("rev", 100, 100); set("ni", -1250, 80); set("oi", 20, 20.2); set("eps", 1, 1);
  assert.equal(of("ni", r, [26]), "was −$1.3B a year earlier"); assert.equal(of("om", r, [26]), "little changed from a year earlier"); assert.equal(of("eps", r, [26]), "little changed from a year earlier"); assert.equal(of("g", r, [26]), "was 0% a year earlier"); assert.equal(of("rev", r, [2]), ""); set("oi", 40, 20); assert.equal(of("om", r, [26]), "−20 points from a year earlier"); r.v.rev[26] = null; assert.equal(of("rev", r, [26]), "");
});
test("shared-out quarters are marked in the statements too", () => { const l = (s, n) => STATEMENTS.find((x) => x.id === s).lines.find((x) => x.name === n), r = made("Est", 2020 * 4, 27); r.est = { cx: [10, 11, 12] }; assert.equal(l("cash", "Capital spending").rough(r, [11]), true); assert.equal(l("cash", "Free cash flow").rough(r, [11]), true); assert.equal(l("cash", "Capital spending").rough(r, [13]), false); assert.equal(l("balance", "Total assets").rough(r, [11]), false); });

test("growth uses the like-for-like pair where a company restated, and the annual report's own years where it gives them", () => {
  const r = made("Split", 2020 * 4, 27), g = METRICS.find((m) => m.id === "g"), rev = METRICS.find((m) => m.id === "rev"), z = 26; r.v.rev = r.v.rev.map((_, i) => (i === z ? 66 : 100)); r.like = { [z]: [66, 60] };
  assert.equal(g.of(r, [z]).toFixed(1), "10.0"); assert.equal(g.of(r, [z - 1]).toFixed(1), "0.0"); assert.equal(g.of(r, [z - 3, z - 2, z - 1, z]).toFixed(1), "1.7"); assert.match(yearOn(rev, r, [z]), /^\+10% /);
});

test("growth is left out where no two figures can be compared, and a year uses the annual report's own pair", () => {
  const r = made("Sale", 2020 * 4, 27), g = METRICS.find((m) => m.id === "g"), rev = METRICS.find((m) => m.id === "rev"); r.v.rev = r.v.rev.map(() => 100); r.like = { 11: 0 }; r.ly = { 2024: [58, 56] };
  assert.equal(g.of(r, [11]), null); assert.equal(g.of(r, [10, 11]), null); assert.equal(yearOn(rev, r, [11]), ""); assert.equal(g.of(r, [16, 17, 18, 19]).toFixed(1), "3.6"); assert.match(yearOn(rev, r, [16, 17, 18, 19]), /^\+4% /); assert.equal(g.of(r, [17, 18, 19, 20]).toFixed(1), "0.0");
});

test("a year to date uses the company's own running total where the quarters do not add up to it", () => {
  const r = made("Split", 2020 * 4, 27), g = METRICS.find((m) => m.id === "g"), rev = METRICS.find((m) => m.id === "rev"); r.v.rev = r.v.rev.map(() => 100); r.y = { eps: {}, rev: { "2025.3": 150, "2024.3": 147 } }; const nine = [20, 21, 22];
  assert.equal(rev.of(r, nine), 150); assert.equal(rev.of(r, [16, 17, 18]), 147); assert.equal(g.of(r, nine).toFixed(1), "2.0"); assert.equal(rev.of(r, [21, 22, 23]), 300); r.ly = { "2024.3": [359, 380] }; assert.equal(g.of(r, [16, 17, 18]).toFixed(1), "-5.5");
});
test("a step in sales that comes from restating them is found where it starts", () => {
  const r = made("Split", 2020 * 4, 27), steps = (mode, own) => { const tl = timeline([r], mode, own); return restated(r, tl).map(tl.name); };
  r.v.rev = r.v.rev.map((_, i) => (i < 12 ? 100 : 60)); r.like = { 12: [60, 59], 13: [60, 58], 14: [60, 59], 15: [60, 59] }; r.ly = { 2023: [240, 235] };      // a division left at the start of 2023
  assert.deepEqual(steps("q"), ["Jan–Mar 2023"]); assert.deepEqual(steps("a"), ["Year to Sep 2023"]); assert.deepEqual(steps("a", true), ["Fiscal 2023"]);
  r.like = { 12: 0, 13: [60, 58] }; r.ly = {}; assert.deepEqual(steps("q"), ["Jan–Mar 2023"]);      // growth unknown in the first quarter
  r.v.rev = r.v.rev.map((_, i) => (i < 12 ? 100 : 97)); r.like = { 12: [97, 97], 13: [97, 97], 14: [97, 97], 15: [97, 97] }; assert.deepEqual(steps("q"), []);      // too small to see
  r.v.rev = r.v.rev.map((_, i) => (i < 12 ? 100 : 60)); r.like = undefined; assert.deepEqual(steps("q"), []);      // a real fall in sales
});
test("under Annual, a step from the first year shown to the second is found even if the first year was a step too", () => {      // GE, 2022 and 2023
  const r = made("Twice", 2020 * 4, 27); r.v.rev = r.v.rev.map((_, i) => (i < 4 ? 100 : i < 8 ? 80 : 50)); r.ly = { 2021: [320, 316], 2022: [200, 196] }; const tl = timeline([r], "a", true);
  assert.equal(tl.name(tl.slots[0]), "Fiscal 2021"); assert.deepEqual(restated(r, tl).map(tl.name), ["Fiscal 2022"]);
});
