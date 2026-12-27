import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import zlib from "node:zlib";
import { extract } from "../update/extract.mjs";

// ---- small made-up filings, one rule at a time ----
const DAY = 864e5, plus = (d, n) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
const row = (start, end, val, o = {}) => ({ ...(start && { start }), end, val, form: "10-Q", filed: plus(end, 30), fy: +end.slice(0, 4), fp: "Q1", accn: "a" + end, ...o });
const K = { form: "10-K", fp: "FY" };
const file = (tags, unit = {}) => ({ cik: 1, entityName: "TEST CO", facts: { "us-gaap": Object.fromEntries(Object.entries(tags).map(([t, r]) => [t, { units: { [unit[t] ?? "USD"]: r } }])), dei: {} } });
const M = 1e6, Q = [["2024-01-01", "2024-03-31"], ["2024-04-01", "2024-06-30"], ["2024-07-01", "2024-09-30"], ["2024-10-01", "2024-12-31"], ["2025-01-01", "2025-03-31"], ["2025-04-01", "2025-06-30"]];
const income = (vals) => vals.map((v, i) => (v == null ? null : row(...Q[i], v * M))).filter(Boolean);      // one direct figure a quarter
const at = (rec, end) => { const i = rec.e.indexOf(end); assert.notEqual(i, -1, `no quarter ending ${end}; have ${rec.e.join(" ")}`); return Object.fromEntries(Object.entries(rec.v).map(([k, a]) => [k, a[i]])); };

const SH = "WeightedAverageNumberOfDilutedSharesOutstanding", PS = "EarningsPerShareDiluted", UNITS = { [SH]: "shares", [PS]: "USD/shares" };
test("cash flow quarters come from the running totals companies file", () => {
  const r = extract(file({ NetIncomeLoss: income([1, 1, 1, 1]), NetCashProvidedByUsedInOperatingActivities: [row("2024-01-01", "2024-03-31", 10 * M), row("2024-01-01", "2024-06-30", 25 * M), row("2024-01-01", "2024-09-30", 45 * M), row("2024-01-01", "2024-12-31", 80 * M, K)] }));
  assert.deepEqual(r.v.ocf, [10, 15, 20, 35]);
});
test("the fourth quarter is the full year minus nine months", () => {
  const r = extract(file({ NetIncomeLoss: [...income([1, 2, 3]), row("2024-01-01", "2024-09-30", 6 * M), row("2024-01-01", "2024-12-31", 11 * M, K)] }));
  assert.deepEqual(r.v.ni, [1, 2, 3, 5]);
});
test("the most recently filed figure for a period wins", () => {
  const r = extract(file({ NetIncomeLoss: [row(...Q[0], 9 * M, { filed: "2025-05-01" }), row(...Q[0], 7 * M, { filed: "2024-05-01" }), ...income([null, 1, 1, 1])] }));
  assert.equal(r.v.ni[0], 9);
});
test("only financial reports count, not rounded figures in shareholder letters", () => {
  const r = extract(file({ NetIncomeLoss: [...income([1, 2, 3]), row("2024-01-01", "2024-09-30", 6 * M), row("2024-01-01", "2024-12-31", 11 * M, K), row("2024-01-01", "2024-12-31", 20 * M, { form: "DEF 14A", filed: "2026-04-06" })] }));
  assert.equal(r.v.ni[3], 5);
});
test("rolling twelve-month totals in quarterly reports are not mistaken for a year", () => {
  const roll = row("2024-07-01", "2025-06-30", 400 * M), r = extract(file({ NetIncomeLoss: income([1, 1, 1, 1, 1, 1]), NetCashProvidedByUsedInOperatingActivities: [row(...Q[4], 5 * M), row("2025-01-01", "2025-06-30", 12 * M), roll] }));
  assert.equal(at(r, "2025-06-30").ocf, 7); assert.equal(at(r, "2024-12-31").ocf, null); assert.equal(r.f0 % 4, 0);
});
test("a quarter the company never reported is a gap, not a shift", () => {
  const r = extract(file({ NetIncomeLoss: income([1, 2, null, 4, 5]) }));
  assert.deepEqual(r.v.ni, [1, 2, null, 4, 5]); assert.equal(r.e.length, 5); assert.equal(r.s0, 2024 * 4);
});
test("revenue stays one unbroken line when the company changes how it labels it", () => {
  const all = income([10, 11, 12, 13]), r = extract(file({ NetIncomeLoss: income([1, 1, 1, 1]), SalesRevenueNet: all.slice(0, 2), Revenues: all.slice(2) }));
  assert.deepEqual(r.v.rev, [10, 11, 12, 13]);
});
test("total revenue is used, not the part that comes from contracts", () => {
  const r = extract(file({ NetIncomeLoss: income([1, 1]), Revenues: income([100, 110]), RevenueFromContractWithCustomerExcludingAssessedTax: income([60, 65]) }));
  assert.deepEqual(r.v.rev, [100, 110]);
});
test("a bank's revenue is its interest income plus its fees when it gives no total", () => {
  const r = extract(file({ NetIncomeLoss: income([1, 1]), InterestIncomeExpenseNet: income([70, 72]), NoninterestIncome: income([30, 31]), RevenueFromContractWithCustomerExcludingAssessedTax: income([12, 12]) }));
  assert.deepEqual(r.v.rev, [100, 103]);
});
test("gross profit is worked out from the cost of revenue when not given", () => {
  const r = extract(file({ NetIncomeLoss: income([1, 1]), Revenues: income([100, 110]), CostOfRevenue: income([40, 50]) }));
  assert.deepEqual(r.v.gp, [60, 60]);
});
test("a year filed again in a special report still counts as the year", () => {
  const r = extract(file({ NetIncomeLoss: [...income([100, 100, 100]), row("2024-01-01", "2024-12-31", 400 * M, K)], [SH]: [...[0, 1, 2].map((i) => row(...Q[i], 100 * M)), row("2024-01-01", "2024-12-31", 100 * M, { form: "8-K" })], [PS]: [...[0, 1, 2].map((i) => row(...Q[i], 1)), row("2024-01-01", "2024-12-31", 4, { form: "8-K" })] }, UNITS));
  assert.equal(r.v.eps[3], 1); assert.equal(r.y.eps[2024], 4);
});
test("a restated year is not mixed with nine months that were not restated", () => {
  const r = extract(file({ NetIncomeLoss: income([1, 1, 1, 1]), Revenues: [...income([25, 25, 25]), row("2024-01-01", "2024-09-30", 75 * M), row("2024-01-01", "2024-09-30", 75 * M, { filed: "2025-11-01" }), row("2024-01-01", "2024-12-31", 100 * M, K), row("2024-01-01", "2024-12-31", 80 * M, { ...K, filed: "2026-02-01", accn: "later", fy: 2025 })] }));
  assert.equal(at(r, "2024-12-31").rev, 25); assert.equal(r.y.rev[2024], 80);
});
test("a total filed for several quarters is shared out and marked as an estimate", () => {
  const r = extract(file({ NetIncomeLoss: income([1, 1, 1, 1]), PaymentsToAcquireProductiveAssets: [row("2024-01-01", "2024-09-30", 90 * M), row("2024-01-01", "2024-12-31", 130 * M, K)] }));
  assert.deepEqual(r.v.cx, [30, 30, 30, 40]); assert.deepEqual(r.est, { cx: [0, 1, 2] });
});
test("an item filed only once a year is kept for the year and left out of the quarters", () => {
  const r = extract(file({ NetIncomeLoss: [...income([1, 1, 1]), row("2024-01-01", "2024-12-31", 4 * M, K)], ResearchAndDevelopmentExpense: [row("2024-01-01", "2024-12-31", 12 * M, K)] }));
  assert.equal(r.v.rd, undefined); assert.equal(r.y.rd[2024], 12);
});
test("a missing quarter inside a filed total is filled in exactly", () => {
  const r = extract(file({ NetIncomeLoss: income([1, 1, 1]), Revenues: [...income([10, null, 30]), row("2024-01-01", "2024-09-30", 60 * M)] }));
  assert.deepEqual(r.v.rev, [10, 20, 30]); assert.equal(r.est, undefined);
});
test("two missing quarters inside a filed year share what is left, and are marked as estimates", () => {
  const r = extract(file({ NetIncomeLoss: [...income([1, 1]), row("2024-01-01", "2024-12-31", 8 * M, K)], Revenues: [...income([10, 20]), row("2024-01-01", "2024-12-31", 100 * M, K)] }));
  assert.deepEqual(r.v.rev, [10, 20, 35, 35]); assert.deepEqual(r.est, { rev: [2, 3], ni: [2, 3] }); assert.equal(r.e.length, 4);
});
test("a year filed under another label than its nine months still gives the fourth quarter", () => {
  const r = extract(file({ NetIncomeLoss: income([1, 1, 1, 1]), PaymentsToAcquirePropertyPlantAndEquipment: [row("2024-01-01", "2024-03-31", 10 * M), row("2024-01-01", "2024-06-30", 25 * M), row("2024-01-01", "2024-09-30", 45 * M)], PaymentsToAcquireOtherPropertyPlantAndEquipment: [row("2024-01-01", "2024-12-31", 80 * M, K)] }));
  assert.deepEqual(r.v.cx, [10, 15, 20, 35]);
});
test("a share count missing between two quarters is taken as their middle", () => {
  const r = extract(file({ NetIncomeLoss: income([100, 100, 100]), [SH]: [row(...Q[0], 60 * M), row(...Q[2], 50 * M)] }, UNITS)); assert.deepEqual(r.v.sh, [60, 55, 50]); assert.deepEqual(r.est.sh, [1]);
});
test("two missing share counts in a row are spaced evenly", () => {
  const r = extract(file({ NetIncomeLoss: income([100, 100, 100, 100]), [SH]: [row(...Q[0], 60 * M), row(...Q[3], 48 * M)] }, UNITS)); assert.deepEqual(r.v.sh, [60, 56, 52, 48]); assert.deepEqual(r.est.sh, [1, 2]);
});
test("a year filed before the company's first quarterly report is kept for the yearly view", () => {
  const r = extract(file({ NetIncomeLoss: [...income([1, 1, 1, 1]), row("2024-01-01", "2024-12-31", 4 * M, K), row("2023-01-01", "2023-12-31", 9 * M, K)] }));
  assert.equal(r.y.ni[2023], 9); assert.deepEqual(r.v.ni.slice(-4), [1, 1, 1, 1]);
});
// ---- mistakes that are really in the filings ----
const yr = (val, o = {}) => row("2024-01-01", "2024-12-31", val * M, { ...K, ...o }), next = (val) => row("2025-01-01", "2025-12-31", val * M, { ...K, filed: "2026-02-20", accn: "later" });
test("a year's total filed as if it were the fourth quarter is not believed", () => {      // Oracle, 2022
  const r = extract(file({ NetIncomeLoss: income([1, 1, 1, 1]), Revenues: [...income([25, 26, 27]), yr(110), row(...Q[3], 110 * M, K)] })); assert.deepEqual(r.v.rev, [25, 26, 27, 32]);
});
test("a restated year under a new label beats an older year under the old one", () => {      // Crane NXT, 2022
  const r = extract(file({ NetIncomeLoss: income([1, 1, 1, 1]), Revenues: [...income([25, 26, 27]), row("2024-01-01", "2024-09-30", 78 * M, { filed: "2025-11-06" }), yr(300)], RevenueFromContractWithCustomerExcludingAssessedTax: [yr(110, { filed: "2026-02-20", accn: "later", fy: 2025 }), next(120)] }));
  assert.deepEqual(r.v.rev.slice(0, 4), [25, 26, 27, 32]);
});
test("a label later reused for one part of revenue does not turn the fourth quarter negative", () => {      // Herc, 2022
  const C = "RevenueFromContractWithCustomerIncludingAssessedTax", late = { filed: "2026-02-13", accn: "later", fy: 2025 };
  const r = extract(file({ NetIncomeLoss: income([1, 1, 1, 1]), [C]: [...income([25, 26, 27]), row("2024-01-01", "2024-09-30", 78 * M), row("2024-01-01", "2024-09-30", 78.2 * M, { filed: "2025-10-24" }), yr(110), yr(14, late), next(15)], Revenues: [yr(110, late), next(120)] }));
  assert.deepEqual(r.v.rev.slice(0, 4), [25, 26, 27, 31.8]);   // the year less the nine months as last filed
});
test("a label for one part of revenue, filed again later than the total, does not replace the total", () => {      // American Tower, 2023
  const after = [["2025-01-01", "2025-03-31"], ["2025-04-01", "2025-06-30"]], C = "RevenueFromContractWithCustomerExcludingAssessedTax", late = { filed: "2026-05-01" };
  const r = extract(file({ NetIncomeLoss: [...income([1, 1, 1, 1]), row(...after[0], M), row(...after[1], M)], Revenues: [...income([100, 101, 102, 103]), row(...after[0], 110 * M), row(...after[1], 111 * M)], [C]: [row(...Q[0], 6 * M, late), row(...Q[1], 7 * M, late), row(...after[0], 8 * M, late), row(...after[1], 9 * M, late)] }));
  assert.deepEqual(r.v.rev, [100, 101, 102, 103, 110, 111]);
});
test("quarters on an old footing are kept when the year was restated without them", () => {      // Clover Health, 2022
  const r = extract(file({ NetIncomeLoss: income([1, 1, 1, 1]), Revenues: [...income([80, 85, 90]), row("2024-01-01", "2024-09-30", 255 * M), yr(350), yr(110, { filed: "2026-02-20", accn: "later", fy: 2025 })] })); assert.deepEqual(r.v.rev, [80, 85, 90, 95]); assert.equal(r.y.rev[2024], 110);
});
test("a stock split is dated by the share count on the cover of each report", () => {      // Palo Alto Networks, 2022: the later quarter was filed only once, after the split
  const f = file({ NetIncomeLoss: income([100, 100, 100, 100, 100]), [SH]: [row(...Q[0], 100 * M), row(...Q[0], 300 * M, { filed: "2025-04-30" }), row(...Q[1], 101 * M), row(...Q[2], 306 * M, { filed: "2024-12-10" }), row(...Q[4], 303 * M, { filed: "2025-04-30" })] }, UNITS);
  f.facts.dei = { EntityCommonStockSharesOutstanding: { units: { shares: [["2024-04-20", 100, "2024-04-30"], ["2024-07-20", 101, "2024-07-30"], ["2024-12-01", 305, "2024-12-10"], ["2025-04-20", 306, "2025-04-30"]].map(([end, v, filed]) => ({ end, val: v * M, filed, form: "10-Q" })) } } };
  assert.deepEqual(extract(f).v.sh.slice(0, 3), [300, 303, 306]);
});
test("one restated earnings figure is not mistaken for a stock split", () => {      // RBC Bearings, 2022
  const r = extract(file({ NetIncomeLoss: income([100, 100, 100]), [SH]: [row(...Q[0], 50 * M), row(...Q[1], 50 * M), row(...Q[2], 50 * M)], [PS]: [row(...Q[0], 3), row(...Q[0], 2, { filed: "2025-04-30" }), row(...Q[1], 2), row(...Q[2], 2)] }, UNITS)); assert.deepEqual(r.v.sh, [50, 50, 50]);
});
test("an uneven reverse split is recognised", () => {      // Sezzle, 38 for 1
  const r = extract(file({ NetIncomeLoss: income([5, 5]), [SH]: [row(...Q[0], 3800 * M), row(...Q[0], 100 * M, { filed: "2025-04-30" }), row(...Q[1], 3838 * M)] }, UNITS)); assert.deepEqual(r.v.sh, [100, 101]);
});
test("a quarter whose revenue really was negative stays negative", () => {      // CNX, early 2022
  const r = extract(file({ NetIncomeLoss: income([1, 1, 1, 1]), Revenues: [...income([-90, 40, 60]), row("2024-01-01", "2024-09-30", 10 * M), yr(130)] })); assert.deepEqual(r.v.rev, [-90, 40, 60, 120]);
});
test("when a quarter is filed twice with start dates a day apart, the later filing counts", () => {      // NetApp, 2022
  const r = extract(file({ NetIncomeLoss: income([1, 1]), Revenues: [row("2024-01-01", "2024-03-31", 16 * M), row("2024-01-02", "2024-03-31", 8 * M), row("2024-01-01", "2024-03-31", 16 * M, { filed: "2025-05-01" }), row(...Q[1], 17 * M)] })); assert.deepEqual(r.v.rev, [16, 17]);
});
test("a share count filed in thousands or millions is put right", () => {      // McDonald's and Nutanix, 2026
  const f = file({ NetIncomeLoss: income([700, 710, 720]), [SH]: [row(...Q[0], 700 * M), row(...Q[1], 710), row(...Q[2], 720000)] }, UNITS); f.facts.dei = { EntityCommonStockSharesOutstanding: { units: { shares: [{ end: "2024-10-20", val: 705 * M, filed: "2024-10-30", form: "10-Q" }] } } };
  assert.deepEqual(extract(f).v.sh, [700, 710, 720]);
});
test("earnings per share with a misplaced decimal point are worked out again, and marked", () => {      // Rush, 2024
  const r = extract(file({ NetIncomeLoss: income([98, 97, 99]), [SH]: [0, 1, 2].map((i) => row(...Q[i], 100 * M)), [PS]: [row(...Q[0], 0.98), row(...Q[1], 97), row(...Q[2], 0.99)] }, UNITS)); assert.deepEqual(r.v.eps, [0.98, 0.97, 0.99]); assert.deepEqual(r.est.eps, [1]);
});
test("a fourth quarter filed with the decimal point misplaced is worked out again too", () => {      // Enpro, 2021
  const r = extract(file({ NetIncomeLoss: income([98, 97, 99, 100]), [SH]: [0, 1, 2].map((i) => row(...Q[i], 100 * M)).concat(row("2024-01-01", "2024-12-31", 100 * M, K)), [PS]: [row(...Q[0], 0.98), row(...Q[1], 0.97), row(...Q[2], 0.99), row(...Q[3], 1000000, K), row("2024-01-01", "2024-12-31", 3.94, K)] }, UNITS)); assert.equal(r.v.eps[3], 1);
});
test("share counts that are all in the wrong unit are put right from the earnings", () => {      // Tempus AI, 2024
  const r = extract(file({ NetIncomeLoss: income([-60, -50, -70]), [SH]: [0, 1, 2].map((i) => row(...Q[i], 100000)), [PS]: [row(...Q[0], -0.6), row(...Q[1], -0.5), row(...Q[2], -0.7)] }, UNITS)); assert.deepEqual(r.v.sh, [100, 100, 100]);
});
test("a gross profit larger than revenue is left out", () => {
  const r = extract(file({ NetIncomeLoss: income([1, 1]), Revenues: income([100, 100]), GrossProfit: income([40, 220]) })); assert.deepEqual(r.v.gp, [40, null]);
});
test("the company number is a number even where the SEC writes it as text", () => { const f = file({ NetIncomeLoss: income([1, 1]) }); f.cik = "0001915657"; assert.equal(extract(f).cik, 1915657); });
test("cash never comes out larger than everything the company owns", () => {      // some file the same investments under two labels
  const r = extract(file({ NetIncomeLoss: income([1]), Assets: [row(null, Q[0][1], 100 * M)], CashAndCashEquivalentsAtCarryingValue: [row(null, Q[0][1], 30 * M)], ShortTermInvestments: [row(null, Q[0][1], 50 * M)], MarketableSecuritiesNoncurrent: [row(null, Q[0][1], 50 * M)] })); assert.deepEqual(r.v.cash, [80]);
});
test("depreciation and amortization filed on separate lines are added together", () => {
  const r = extract(file({ NetIncomeLoss: income([1, 1]), Depreciation: income([10, 11]), AmortizationOfIntangibleAssets: income([2, 3]) }));
  assert.deepEqual(r.v.da, [12, 14]);
});
test("buybacks shown only in the statement of equity are counted", () => {
  const r = extract(file({ NetIncomeLoss: income([1, 1]), NetCashProvidedByUsedInOperatingActivities: income([5, 5]), StockRepurchasedDuringPeriodValue: income([7, 8]) }));
  assert.deepEqual(r.v.bb, [7, 8]);
});
test("a partnership's units and earnings per unit count as shares and earnings per share", () => {
  const U = "WeightedAverageLimitedPartnershipUnitsOutstandingDiluted", PU = "NetIncomeLossNetOfTaxPerOutstandingLimitedPartnershipUnitDiluted";
  const r = extract(file({ NetIncomeLoss: income([100, 120]), [U]: [row(...Q[0], 50 * M), row(...Q[1], 50 * M)], [PU]: [row(...Q[0], 2), row(...Q[1], 2.4)] }, { [U]: "shares", [PU]: "USD/shares" }));
  assert.deepEqual([r.v.sh, r.v.eps], [[50, 50], [2, 2.4]]);
});
test("a share count filed only by share class is worked out from earnings, and marked as an estimate", () => {
  const r = extract(file({ NetIncomeLoss: income([100, 120, 130]), [SH]: [row(...Q[2], 50 * M)], [PS]: [row(...Q[0], 2), row(...Q[1], 2.4), row(...Q[2], 2.6)] }, UNITS));
  assert.deepEqual(r.v.sh, [50, 50, 50]); assert.deepEqual(r.est, { sh: [0, 1] });
});
const held = (end, val) => row(null, end, val * M);
test("a company with no debt under any label has none", () => {
  const r = extract(file({ NetIncomeLoss: income([1, 1]), Assets: [held(Q[0][1], 50), held(Q[1][1], 60)] })); assert.deepEqual(r.v.debt, [0, 0]);
});
test("debt under a label that cannot be added up is left unknown, not shown as none", () => {
  const r = extract(file({ NetIncomeLoss: income([1, 1]), Assets: [held(Q[0][1], 50), held(Q[1][1], 60)], OtherBorrowings: [held(Q[1][1], 20)] })); assert.equal(r.v.debt, undefined);
});
test("what a company does not report stays empty", () => {
  const r = extract(file({ NetIncomeLoss: income([1, 1]), Revenues: income([100, 110]) }));
  assert.equal(r.v.oi, undefined); assert.equal(r.v.gp, undefined);
});
test("old per-share figures move to today's share count after a split", () => {
  const sh = "WeightedAverageNumberOfDilutedSharesOutstanding", eps = "EarningsPerShareDiluted";
  const r = extract(file({ NetIncomeLoss: income([100, 100, 100, 100, 100]),
    [sh]: [row(...Q[0], 100 * M), row(...Q[1], 100 * M), row(...Q[2], 100 * M), row(...Q[4], 1000 * M), row(...Q[0], 1000 * M, { filed: "2025-04-30" })],
    [eps]: [row(...Q[0], 1), row(...Q[1], 1.02), row(...Q[2], 1.04), row(...Q[4], 0.1), row(...Q[0], 0.1, { filed: "2025-04-30" })] }, { [sh]: "shares", [eps]: "USD/shares" }));
  assert.deepEqual([at(r, "2024-06-30").eps, at(r, "2024-09-30").eps, at(r, "2025-03-31").eps], [0.102, 0.104, 0.1]); assert.equal(at(r, "2024-06-30").sh, 1000);
});
test("fourth-quarter earnings per share leave out preferred dividends, as the other quarters do", () => {
  const r = extract(file({ NetIncomeLoss: [...income([100, 100, 100]), row("2024-01-01", "2024-09-30", 300 * M), row("2024-01-01", "2024-12-31", 410 * M, K)],
    [SH]: [...[0, 1, 2, 4].map((i) => row(...Q[i], 100 * M)), row("2024-01-01", "2024-12-31", 100 * M, K)], [PS]: [...[0, 1, 2].map((i) => row(...Q[i], 0.9)), row("2024-01-01", "2024-12-31", 3.7, K)] }, UNITS));
  assert.equal(at(r, "2024-12-31").eps, 1);
});
test("the fourth quarter's share count sits between the quarters around it", () => {
  const r = extract(file({ NetIncomeLoss: income([100, 100, 100, 100, 100]), [SH]: [row(...Q[0], 110 * M), row(...Q[1], 108 * M), row(...Q[2], 104 * M), row(...Q[4], 100 * M), row("2024-01-01", "2024-12-31", 109 * M, K)] }, UNITS));
  assert.equal(at(r, "2024-12-31").sh, 102);
});
test("quarters line up with the closest calendar quarter", () => {
  const ends = ["2025-04-27", "2025-07-27", "2025-10-26", "2026-01-25"]; let s = "2025-01-27";
  const r = extract(file({ NetIncomeLoss: ends.map((e) => { const x = row(s, e, M); s = plus(e, 1); return x; }) }));
  assert.equal(r.s0, 2025 * 4 + 0);
});
test("twelve and sixteen week quarters still give one per calendar quarter", () => {
  const ends = ["2024-11-24", "2025-02-16", "2025-05-11", "2025-08-31", "2025-11-23"]; let s = "2024-09-02";
  const r = extract(file({ NetIncomeLoss: ends.map((e) => { const x = row(s, e, M); s = plus(e, 1); return x; }) }));
  assert.equal(r.e.length, 5); assert.equal(r.s0, 2024 * 4 + 3);
});
test("fiscal years carry the company's own name for them", () => {
  const year = (fy) => extract(file({ NetIncomeLoss: [row("2025-02-03", "2026-02-01", 9 * M, { ...K, fy }), row("2025-02-03", "2025-05-04", M), row("2025-05-05", "2025-08-03", M), row("2025-08-04", "2025-11-02", M), row("2025-02-03", "2025-11-02", 3 * M)] }));
  assert.equal(year(2025).f0, 2025 * 4); assert.equal(year(2026).f0, 2026 * 4);
});

// ---- real filings against results the companies published ($ millions, per share in $) ----
const load = (t) => JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(`./fixtures/${t}.json.gz`, import.meta.url)))), cache = {}, real = (t) => (cache[t] ??= extract(load(t)));
const near = (got, want, tol, msg) => assert.ok(got != null && Math.abs(got - want) <= tol, `${msg}: got ${got}, published ${want}`);
for (const [t, end, want] of [
  ["MSFT", "2025-06-30", { rev: 76441, oi: 34323, ni: 27233, eps: 3.65, ocf: 42647, cx: 17079 }], ["MSFT", "2024-06-30", { rev: 64727, oi: 27925, ni: 22036, eps: 2.95 }], ["MSFT", "2026-09-30", { rev: 92279, ni: 36629, eps: 4.92 }],
  ["AAPL", "2025-09-27", { rev: 102466, ni: 27466, eps: 1.85 }], ["AAPL", "2024-09-28", { rev: 94930, ni: 14736, eps: 0.97 }], ["AAPL", "2023-12-30", { rev: 119575, ni: 33916, eps: 2.18 }],
  ["NVDA", "2024-01-28", { rev: 22103, ni: 12285, eps: 0.49 }], ["NVDA", "2021-05-02", { rev: 5661, ni: 1912, eps: 0.076 }], ["NVDA", "2025-01-26", { rev: 39331, ni: 22091, eps: 0.89 }],
  ["AMZN", "2024-12-31", { rev: 187792, ni: 20004, eps: 1.86 }], ["AMZN", "2021-12-31", { rev: 137412, ni: 14323, eps: 1.39 }],
  ["GOOGL", "2024-12-31", { rev: 96469, ni: 26536, eps: 2.15, gp: 55856 }], ["META", "2024-12-31", { rev: 48385, ni: 20838, eps: 8.02 }],
  ["COST", "2025-08-31", { rev: 86156, ni: 2610, eps: 5.87 }], ["WMT", "2025-01-31", { rev: 180554, ni: 5254, eps: 0.65 }], ["TSLA", "2022-06-30", { rev: 16934, eps: 0.65 }], ["JPM", "2024-12-31", { rev: 42768, ni: 14005, eps: 4.81 }],
]) test(`${t} quarter ending ${end} matches its published results`, () => { const got = at(real(t), end); for (const [k, v] of Object.entries(want)) near(got[k], v, k === "eps" ? 0.012 : 0.5, k); });
test("published full-year earnings per share are kept as reported", () => {
  near(real("MSFT").y.eps[2025], 13.64, 0.001, "MSFT"); near(real("AAPL").y.eps[2025], 7.46, 0.001, "AAPL"); near(real("NVDA").y.eps[2025], 2.94, 0.001, "NVDA"); near(real("AMZN").y.eps[2021], 64.81 / 20, 0.003, "AMZN");
});
test("cash and debt include what each company calls them", () => {   // from the September and October 2026 balance sheets
  const last = (t) => { const r = real(t), i = r.e.length - 1; return Object.fromEntries(Object.entries(r.v).map(([k, a]) => [k, a[i]])); };
  near(last("MSFT").cash, 64509, 1, "MSFT cash"); near(last("MSFT").debt, 35481, 1, "MSFT debt"); near(last("AAPL").cash, 136935, 1, "AAPL cash"); near(last("AAPL").debt, 80111, 1, "AAPL debt"); near(last("NVDA").cash, 97731, 1, "NVDA cash"); near(last("NVDA").debt, 32371, 1, "NVDA debt");
});
test("Nvidia's capital spending for fiscal 2023 adds up to its annual report", () => {
  const r = real("NVDA"), i = r.e.indexOf("2023-01-29"); near(r.v.cx[i], 509, 0.5, "fourth quarter"); near(r.v.cx[i] + r.v.cx[i - 1] + r.v.cx[i - 2] + r.v.cx[i - 3], 1833, 0.5, "year"); assert.ok(r.est.cx.includes(i - 1));
});
test("Alphabet has a share count for every quarter, although it files some by share class", () => { const r = real("GOOGL"); assert.ok(r.v.sh.slice(-21).every((x) => x > 11000 && x < 15000), r.v.sh.join(" ")); });
test("Meta had no debt before August 2022", () => { const r = real("META"); assert.equal(r.v.debt[r.e.indexOf("2021-12-31")], 0); assert.ok(r.v.debt[r.e.indexOf("2022-12-31")] > 9000); });
test("Microsoft files depreciation by quarter only since September 2024, and by year before that", () => { const r = real("MSFT"); near(r.v.da.at(-9), 4700 + 1400, 0.5, "first quarter"); near(r.y.da[2023], 11000 + 2500, 0.5, "fiscal 2023"); });
test("every test company has at least five years of quarters", () => { for (const t of ["MSFT", "AAPL", "NVDA", "AMZN", "GOOGL", "META", "COST", "WMT", "TSLA", "JPM", "KO", "JNJ", "BRKB"]) assert.ok(real(t).e.length >= 24, `${t} has ${real(t).e.length}`); });

const owes = (tags) => extract(file({ NetIncomeLoss: income([1, 1]), Assets: [held(Q[0][1], 90000), held(Q[1][1], 90000)], ...Object.fromEntries(Object.entries(tags).map(([t, x]) => [t, [held(Q[0][1], x), held(Q[1][1], x)]])) }));
test("long-term debt filed together with the part due soon counts in full", () => {      // JPMorgan, September 2026: 460 + 71 billion
  assert.deepEqual(owes({ LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities: 460160, ShortTermBorrowings: 71339 }).v.debt, [531499, 531499]);
});
test("a filed total wins when the parts found fall far short of it", () => {
  assert.deepEqual(owes({ ConvertibleDebtNoncurrent: 475, LongTermDebt: 15271 }).v.debt, [15271, 15271]);      // Sunrun
  assert.deepEqual(owes({ LongTermDebt: 0, DebtAndCapitalLeaseObligations: 8230 }).v.debt, [8230, 8230]);      // U-Haul
  assert.deepEqual(owes({ LongTermDebtNoncurrent: 40000, LongTermDebtCurrent: 3000, LongTermDebt: 45000 }).v.debt, [43000, 43000]);      // close: the balance sheet's own lines stay
});
test("debt is left unknown when one kind alone is far bigger than everything that adds up", () => {
  assert.equal(owes({ DebtCurrent: 4038, SeniorNotes: 16786 }).v.debt, undefined);      // Teva
  assert.equal(owes({ LongTermDebtCurrent: 20, SecuredLongTermDebt: 2148 }).v.debt, undefined); assert.equal(owes({ ConvertibleLongTermNotesPayable: 942, DebtInstrumentCarryingAmount: 2236 }).v.debt, undefined);
  assert.deepEqual(owes({ LongTermDebtNoncurrent: 19768, DebtCurrent: 962, DebtInstrumentCarryingAmount: 36356 }).v.debt, [20730, 20730]);      // Prudential: the balance sheet's own lines are complete
  assert.equal(owes({ SecuritiesSoldUnderAgreementsToRepurchase: 18000 }).v.debt, undefined);      // Armour: borrowing against bonds is not "no debt"
});
test("a company that holds customers' deposits is marked as a bank", () => {
  assert.equal(owes({ Deposits: 49000 }).bank, true); assert.equal(owes({ Deposits: 900 }).bank, undefined); assert.equal(owes({}).bank, undefined);
});

// ---- companies that sell or split off a division restate earlier periods, a few at a time ----
const REV = "Revenues", q3 = ["2025-07-01", "2025-09-30"], on = (r, k = "rev") => Object.fromEntries(r.e.map((e, i) => [e, r.v[k]?.[i]]));
/** Seven quarters of a company that splits off 40% of its sales in July 2025: 2024 as first filed, then the third-quarter report restates only the same quarter of 2024. */
const split = [row(...Q[0], 100 * M), row(...Q[1], 100 * M), row("2024-01-01", "2024-06-30", 200 * M), row(...Q[2], 100 * M), row("2024-01-01", "2024-09-30", 300 * M), row("2024-01-01", "2024-12-31", 410 * M, { ...K, filed: "2025-02-10" }), row(...Q[4], 104 * M), row(...Q[5], 106 * M), row("2025-01-01", "2025-06-30", 210 * M),
  row(...q3, 66 * M), row("2025-01-01", "2025-09-30", 190 * M), row(...Q[2], 60 * M, { filed: "2025-10-30", accn: "a2025-09-30" }), row("2024-01-01", "2024-09-30", 180 * M, { filed: "2025-10-30", accn: "a2025-09-30" })];
test("a fourth quarter is the year minus nine months as both stood at the time, not nine months restated later", () => { assert.equal(on(extract(file({ [REV]: split })))["2024-12-31"], 110); });
test("one restated quarter among quarters that were not keeps its first figure, and growth still compares like with like", () => {      // Honeywell, October 2026
  const r = extract(file({ [REV]: split, OperatingIncomeLoss: [row(...Q[2], 20 * M), row(...Q[2], 6 * M, { filed: "2025-10-30" }), row(...q3, 7 * M)] })); assert.deepEqual(r.v.rev, [100, 100, 100, 110, 104, 106, 66]); assert.equal(on(r, "oi")["2024-09-30"], 20); assert.deepEqual(r.like, { 6: [66, 60] });
});
test("quarters restated together are used as restated; the year before them is compared on the old footing", () => {      // Johnson & Johnson and Kenvue, 2023
  const all = [...split, row("2024-01-01", "2024-12-31", 250 * M, { ...K, filed: "2026-02-10" }), row(...Q[4], 63 * M, { filed: "2026-04-30" }), row(...Q[5], 64 * M, { filed: "2026-07-30" }), row("2023-07-01", "2023-09-30", 95 * M), row("2025-10-01", "2025-12-31", 70 * M, { filed: "2026-02-10" })], r = extract(file({ [REV]: all })), v = on(r);
  assert.equal(v["2024-09-30"], 60); assert.equal(v["2024-12-31"], 70); assert.equal(v["2025-03-31"], 63); assert.equal(v["2025-06-30"], 64); assert.equal(v["2025-09-30"], 66); assert.deepEqual(r.like[r.e.indexOf("2024-09-30")], [100, 95]);
});
test("a whole year filed under the fourth quarter's dates is read as the year", () => {      // L3Harris, 2025 annual report
  const nine = (x) => row("2024-01-01", "2024-09-30", x * M), year = (x) => row(...Q[3], x * M, { ...K, accn: "k" }); const r = extract(file({ [REV]: [...income([51, 54, 57]), nine(162), year(219)], NetIncomeLoss: [...income([4, 5, 5]), nine(14), year(16)] })); assert.equal(on(r)["2024-12-31"], 57); assert.equal(on(r, "ni")["2024-12-31"], 2);
});
test("a net figure that dips below zero is not capital spending", () => {      // ConocoPhillips
  assert.equal(extract(file({ NetIncomeLoss: income([1, 1]), PaymentsForProceedsFromProductiveAssets: income([-173, 5]) })).v.cx, undefined); assert.deepEqual(extract(file({ NetIncomeLoss: income([1, 1]), PaymentsForProceedsFromProductiveAssets: income([8, 5]) })).v.cx, [8, 5]);
});

/** A company that sells a division in the fourth quarter of 2024: the annual report leaves it out of 2024 and 2023, and the 2025 reports then leave it out of each 2024 period they compare with. */
const later = (d) => ({ filed: d, accn: "r" + d }), within = (end) => ({ filed: plus(end, 30), accn: "a" + end }), sale = [row("2023-01-01", "2023-03-31", 125 * M), row("2023-01-01", "2023-06-30", 252 * M), row("2023-04-01", "2023-06-30", 127 * M), row("2023-07-01", "2023-09-30", 128 * M), row("2023-01-01", "2023-09-30", 380 * M), row("2023-01-01", "2023-12-31", 518 * M, { ...K, ...later("2024-02-10") }),
  row(...Q[0], 120 * M), row("2023-01-01", "2023-03-31", 125 * M, within("2024-03-31")), row(...Q[1], 118 * M), row("2023-04-01", "2023-06-30", 127 * M, within("2024-06-30")), row("2024-01-01", "2024-06-30", 238 * M), row("2023-01-01", "2023-06-30", 252 * M, within("2024-06-30")),
  row(...Q[2], 121 * M), row("2023-07-01", "2023-09-30", 128 * M, within("2024-09-30")), row("2024-01-01", "2024-09-30", 359 * M), row("2023-01-01", "2023-09-30", 380 * M, within("2024-09-30")), row("2024-01-01", "2024-12-31", 416 * M, { ...K, ...later("2025-02-10") }), row("2023-01-01", "2023-12-31", 412 * M, { ...K, ...later("2025-02-10") })];
const after = [row(...Q[4], 104 * M), row(...Q[0], 100 * M, within("2025-03-31")), row(...Q[5], 101 * M), row("2025-01-01", "2025-06-30", 205 * M), row(...Q[1], 98 * M, within("2025-06-30")), row("2024-01-01", "2024-06-30", 198 * M, within("2025-06-30")), row(...q3, 106 * M), row("2025-01-01", "2025-09-30", 311 * M), row(...Q[2], 103 * M, within("2025-09-30")), row("2024-01-01", "2024-09-30", 301 * M, within("2025-09-30"))];
test("quarters restated a year later stay restated, even where the old figures are closer to the quarter that follows", () => {      // Pfizer and Upjohn, 2020
  const v = on(extract(file({ [REV]: [...sale, ...after] }))); assert.deepEqual([v["2024-03-31"], v["2024-06-30"], v["2024-09-30"], v["2024-12-31"], v["2025-03-31"]], [100, 98, 103, 115, 104]);
});
test("growth is compared on the footing both periods were reported on, and is left unknown where there is none", () => {      // IBM and Kyndryl, 2021
  const r = extract(file({ [REV]: [...sale, ...after] })), i = (e) => r.e.indexOf(e); assert.deepEqual(r.like[i("2024-03-31")], [120, 125]); assert.deepEqual(r.like[i("2024-09-30")], [121, 128]); assert.equal(r.like[i("2024-12-31")], 0); assert.equal(r.like[i("2025-03-31")], undefined);
});
test("the fourth quarter is left out when the annual report leaves a division out and the nine months still have it", () => {
  const r = extract(file({ [REV]: sale, OperatingIncomeLoss: [...income([10, 10, 10]), row("2024-01-01", "2024-09-30", 30 * M), row("2024-01-01", "2024-12-31", 35 * M, K)], NetIncomeLoss: [...income([6, 6, 6]), row("2024-01-01", "2024-09-30", 18 * M), row("2024-01-01", "2024-12-31", 25 * M, K)] })), z = at(r, "2024-12-31");
  assert.equal(z.rev, null); assert.equal(z.oi, null); assert.equal(z.ni, 7); assert.equal(r.y.rev[2024], 416); assert.equal(r.y.oi[2024], 35); assert.equal(at(r, "2023-12-31").rev, 138);
});
test("costs and profits of the whole company are not set beside sales that leave out what it sold", () => {      // Western Digital, 2023: a later report gives the sales of its quarters without the part it split off, and nothing else
  const ten = { ...K, ...later("2025-02-10") }, told = (old, now, ago, whole) => [...income([old, old, old]), row("2024-01-01", "2024-09-30", 3 * old * M), row("2024-01-01", "2024-12-31", whole * M, ten), row(...Q[4], now * M), row(...Q[0], ago * M, within("2025-03-31"))];
  const r = extract(file({ [REV]: [...told(100, 52, 50, 200), ...[0, 1, 2, 3].map((i) => row(...Q[i], 50 * M, ten))], CostOfRevenue: told(60, 31, 30, 118), GrossProfit: told(40, 21, 20, 82), OperatingIncomeLoss: told(20, 10, 9, 38), NetIncomeLoss: told(12, 6, 12, 48) }));
  assert.deepEqual(r.v.rev, [50, 50, 50, 50, 52]); assert.deepEqual(r.v.cost, [30, null, null, null, 31]); assert.deepEqual(r.v.gp, [20, null, null, null, 21]); assert.deepEqual(r.v.oi, [9, null, null, null, 10]); assert.deepEqual(r.v.ni, [12, 12, 12, 12, 6]);
  assert.equal(r.y.cost[2024], 118, "the year is known"); assert.equal(r.est, undefined, "and is not shared out over the quarters");
  const costs = [...told(60, 31, 30, 118), ...[1, 2].map((i) => row(...Q[i], 28 * M, ten))]; assert.deepEqual(extract(file({ [REV]: [...told(100, 52, 50, 200), ...[0, 1, 2, 3].map((i) => row(...Q[i], 50 * M, ten))], CostOfRevenue: costs, NetIncomeLoss: told(12, 6, 12, 48) })).v.gp, [20, 22, 22, 18, 21], "sales less costs, where both leave it out");      // GE, 2022; the last quarter's costs are 118 less 30 and twice 28
});
test("a small restatement of sales is no reason to leave out costs and profits", () => {
  const ten = { ...K, ...later("2025-02-10") }, r = extract(file({ [REV]: [...income([100, 100, 100]), ...[0, 1, 2, 3].map((i) => row(...Q[i], 96 * M, ten)), row(...Q[4], 97 * M)], OperatingIncomeLoss: income([20, 21, 22, 23, 24]) })); assert.deepEqual(r.v.rev, [96, 96, 96, 96, 97]); assert.deepEqual(r.v.oi, [20, 21, 22, 23, 24]);
});
test("a second split within a year of the first: a quarter goes back to the figure from the footing of the quarters after it", () => {      // Honeywell, October 2026
  const ten = { ...K, ...later("2025-02-10") }, r = extract(file({ [REV]: [row("2023-01-01", "2023-12-31", 420 * M, { ...K, ...later("2024-02-10") }), row("2023-01-01", "2023-12-31", 370 * M, ten), row(...Q[0], 98 * M), row(...Q[1], 103 * M), row("2024-01-01", "2024-06-30", 201 * M), row(...Q[2], 104 * M), row("2024-01-01", "2024-09-30", 305 * M),
    row(...Q[0], 89 * M, ten), row(...Q[1], 93 * M, ten), row(...Q[2], 94 * M, ten), row(...Q[3], 98 * M, ten), row("2024-01-01", "2024-12-31", 374 * M, ten), row(...Q[4], 91 * M), row(...Q[0], 89 * M, within("2025-03-31")), row(...Q[5], 97 * M), row("2025-01-01", "2025-06-30", 188 * M), row(...Q[1], 93 * M, within("2025-06-30")),
    row(...q3, 50 * M), row("2025-01-01", "2025-09-30", 150 * M), row(...Q[2], 49 * M, within("2025-09-30")), row("2024-01-01", "2024-09-30", 147 * M, within("2025-09-30"))] }));
  const v = on(r); assert.deepEqual([v["2024-03-31"], v["2024-06-30"], v["2024-09-30"], v["2024-12-31"], v["2025-03-31"], v["2025-06-30"], v["2025-09-30"]], [89, 93, 94, 98, 91, 97, 50]); assert.deepEqual(r.like, { [r.e.indexOf("2025-09-30")]: [50, 49] });
  assert.equal(r.y.rev["2025.3"], 150); assert.equal(r.y.rev["2024.3"], 147); assert.equal(r.y.rev["2025.2"], undefined); assert.equal(r.ly, undefined);
});
test("a year that was restated is compared with the year before it on the footing they share", () => {      // GE and GE Vernova: 2022 was restated in the 2024 report, 2021 was not
  const ten = (y, vals) => vals.map((x, k) => row(`${y - k}-01-01`, `${y - k}-12-31`, x * M, { ...K, filed: `${y + 1}-02-10`, accn: "k" + y, fy: y })); const r = extract(file({ [REV]: [...ten(2021, [57, 55, 54]), ...ten(2022, [58, 56, 55]), ...ten(2023, [68, 58, 56]), ...ten(2024, [39, 35, 29])] }));
  assert.deepEqual(r.y.rev, { 2019: 54, 2020: 55, 2021: 56, 2022: 29, 2023: 35, 2024: 39 }); assert.deepEqual(r.ly, { 2022: [58, 56] });
});
test("a label that comes to cover less, while the total stays the same, is not a new footing", () => {      // Pfizer, 2023 annual report
  const nine = [row(...Q[0], 20 * M), row(...Q[1], 21 * M), row(...Q[2], 22 * M), row("2024-01-01", "2024-09-30", 63 * M)], ten = { ...K, ...later("2025-02-10") };
  const r = extract(file({ [REV]: [...nine, row("2024-01-01", "2024-12-31", 86 * M, ten), row("2023-01-01", "2023-12-31", 81 * M, ten)], RevenueFromContractWithCustomerExcludingAssessedTax: [row("2023-01-01", "2023-12-31", 81 * M, { ...K, ...later("2024-02-10") }), row("2023-01-01", "2023-12-31", 73 * M, ten), row("2024-01-01", "2024-12-31", 77 * M, ten)] })); assert.equal(on(r)["2024-12-31"], 23);
});

test("a year to date is compared with the one a year earlier in the same report", () => {      // Honeywell and Solstice: 2024 was restated in the 2025 reports, 2023 was not
  const r = extract(file({ [REV]: [...sale, ...after] })); assert.equal(r.y.rev?.["2024.3"], undefined); assert.deepEqual(r.ly, { "2024.2": [238, 252], "2024.3": [359, 380] });
});
test("a year's sales filed under a quarter's dates are left out", () => {      // Carpenter Technology, 2023; Vicor, 2025
  const ten = { ...K, accn: "k" }, quarters = [...income([52, 58, 69]), row("2024-01-01", "2024-09-30", 179 * M), row("2024-01-01", "2024-12-31", 255 * M, ten), row("2023-01-01", "2023-12-31", 184 * M, ten)];
  assert.equal(on(extract(file({ [REV]: [...quarters, row(...Q[3], 184 * M, ten)] })))["2024-12-31"], 76); assert.deepEqual(extract(file({ [REV]: [...quarters, row(...Q[2], 255 * M, ten)] })).v.rev.slice(-4), [52, 58, 69, 76]);
});
test("a label that covers a part of sales in some reports and all of them in others is used only where it covers all", () => {      // Union Pacific, 2020
  const RFC = "RevenueFromContractWithCustomerExcludingAssessedTax", nine = (x, y = 2024, o) => row(`${y}-01-01`, `${y}-09-30`, x * M, o), all = (x, y, o) => row(`${y}-01-01`, `${y}-12-31`, x * M, { ...K, ...o });
  const r = extract(file({ [REV]: [...income([52, 42, 49]), nine(143), all(195, 2024), row(...Q[4], 50 * M)], [RFC]: [...income([48, 39, 46]), nine(133), all(195, 2024, later("2026-02-10")), all(218, 2025, later("2026-02-10")), row(...Q[4], 46 * M), row(...Q[4], 50 * M, later("2026-04-30")), row("2026-01-01", "2026-03-31", 55 * M, later("2026-04-30"))] }));
  const v = on(r); assert.deepEqual([v["2024-03-31"], v["2024-09-30"], v["2024-12-31"], v["2025-03-31"], v["2026-03-31"]], [52, 49, 52, 50, 55]);
});
test("a new footing begins with the first report after the last one on the old", () => {      // Lionsgate Studios, 2025: a new company, so its quarterly reports had nothing earlier to restate
  const ten = (y, vals) => vals.map((x, k) => row(`${y - k}-01-01`, `${y - k}-12-31`, x * M, { ...K, filed: `${y + 1}-02-20`, accn: "k" + y })), nine = (y, x, o) => row(`${y}-01-01`, `${y}-09-30`, x * M, o);
  const r = extract(file({ [REV]: [...ten(2024, [320, 299]), ...ten(2025, [263, 259, 245]), row(...Q[4], 53 * M), row(...Q[0], 49 * M, within("2025-03-31")), row(...Q[5], 47 * M), row(...Q[1], 60 * M, within("2025-06-30")), row(...q3, 72 * M), nine(2025, 172), row(...Q[2], 63 * M, within("2025-09-30")), nine(2024, 172, within("2025-09-30"))] }));
  const v = on(r); assert.equal(v["2024-12-31"], 87); assert.equal(v["2025-12-31"], 91);
});
test("a first quarter is put on the footing of the half year that follows it", () => {      // Enviri, second quarter 2026
  const r = extract(file({ [REV]: [row(...Q[0], 55 * M, within("2025-03-31")), row(...Q[4], 55 * M), row(...Q[1], 32 * M, within("2025-06-30")), row("2024-01-01", "2024-06-30", 63 * M, within("2025-06-30")), row(...Q[5], 19 * M), row("2025-01-01", "2025-06-30", 51 * M)] })), v = on(r);
  assert.deepEqual([v["2024-03-31"], v["2024-06-30"], v["2025-03-31"], v["2025-06-30"]], [31, 32, 32, 19]);
});

test("a total filed once at a smaller label's figure stays the total", () => {      // Targa Resources, 2023
  const RFC = "RevenueFromContractWithCustomerExcludingAssessedTax", year = (y, x, o) => row(`${y}-01-01`, `${y}-12-31`, x * M, { ...K, ...o }), nine = (x) => row("2024-01-01", "2024-09-30", x * M), ten = later("2025-02-10"), old = later("2024-02-10");
  assert.equal(on(extract(file({ [REV]: [...income([60, 61, 62]), nine(183), year(2024, 250, ten), year(2023, 240, ten), year(2023, 200, old)], [RFC]: [...income([50, 51, 52]), nine(153), year(2024, 205, ten), year(2023, 200, ten)] })))["2024-12-31"], 67);
});

// ---- several revenue labels in one report: which one has the total? ----
const CUST = "RevenueFromContractWithCustomerExcludingAssessedTax", four = [100, 101, 102, 103];
test("the total is the label that equals costs plus profit", () => {
  const shown = (tags) => extract(file({ NetIncomeLoss: income([1, 1, 1, 1]), ...Object.fromEntries(Object.entries(tags).map(([t, v]) => [t, income(v)])) })).v.rev, more = (n) => four.map((x) => x + n);
  assert.deepEqual(shown({ [REV]: four, [CUST]: more(20), CostsAndExpenses: more(-30), OperatingIncomeLoss: [30, 30, 30, 30] }), four);      // Williams: losses on contracts bring the total below what customers paid
  assert.deepEqual(shown({ [REV]: more(20), [CUST]: four, CostsAndExpenses: more(-30), OperatingIncomeLoss: [30, 30, 30, 30] }), four);      // Hasbro: "Revenues" counts sales between its own divisions
  assert.deepEqual(shown({ [REV]: more(-20), [CUST]: four, CostOfRevenue: more(-60), GrossProfit: [60, 60, 60, 60] }), four);      // NetApp: "Revenues" is one division
});
test("where costs and profit do not tell, the label for total revenue counts, unless it is far smaller", () => {
  const rows = (f) => [...[100, 101, 102, 103, 104, 105].map((x, i) => row(...Q[i], f(x) * M)), row("2024-01-01", "2024-06-30", f(201) * M), row("2024-01-01", "2024-09-30", f(303) * M), row("2024-01-01", "2024-12-31", f(406) * M, K), row("2025-01-01", "2025-06-30", f(209) * M)], whole = [100, 101, 102, 103, 104, 105];
  assert.deepEqual(extract(file({ [REV]: rows((x) => x), [CUST]: rows((x) => 1.25 * x) })).v.rev, whole);      // Devon Energy
  assert.deepEqual(extract(file({ [REV]: rows((x) => 0.25 * x), [CUST]: rows((x) => x) })).v.rev, whole);      // Blue Owl
  assert.deepEqual(extract({ ...file({ [REV]: rows((x) => 1.25 * x), [CUST]: rows((x) => x) }), cik: 1060391 }).v.rev, whole);      // Republic Services
});
test("a label for a part of sales never lends its nine months to the total's year", () => {      // Sempra, 2024: the total is filed beside the part in annual reports only
  const REG = "RegulatedAndUnregulatedOperatingRevenue", yr = (y, x) => row(`${y}-01-01`, `${y}-12-31`, x * M, { ...K, accn: "k" }), costs = (y, x) => [yr(y, x)];
  const r = extract(file({ [REG]: income([36, 30, 28]), [REV]: [yr(2024, 132), yr(2023, 125), yr(2022, 120)], [CUST]: [...income([33, 27, 25]), row("2024-01-01", "2024-09-30", 85 * M), yr(2024, 120), yr(2023, 113), yr(2022, 109)], CostsAndExpenses: [...costs(2024, 100), ...costs(2023, 95), ...costs(2022, 90)], OperatingIncomeLoss: [...costs(2024, 32), ...costs(2023, 30), ...costs(2022, 30)] }));
  assert.equal(on(r)["2024-12-31"], 38);
});
test("a label that equals costs plus profit only now and then does so by chance", () => {      // Service Properties: 4 of 85 times what its hotels take in, without the rent
  const years = [2022, 2023, 2024, 2025], sales = (f) => years.flatMap((y) => ytd(y, [100, 201, 303, 406].map((x) => f(x)))), some = (x) => [2023, 2024, 2025].map((y) => row(`${y}-01-01`, `${y}-06-30`, x * M));
  assert.deepEqual(extract(file({ [REV]: sales((x) => x), [CUST]: sales((x) => 0.75 * x), CostsAndExpenses: some(140.75), OperatingIncomeLoss: some(10) })).v.rev.slice(-4), [100, 101, 102, 103]);
});
test("the rent is the revenue of a company that lets its buildings and gives no total", () => {
  const RENT = "OperatingLeaseLeaseIncome", land = { RealEstateInvestmentPropertyNet: [row(null, "2024-12-31", 9000 * M)] }, rent = income([388.8, 390, 380, 381.1]), co = (tags) => extract(file({ NetIncomeLoss: income([1, 1, 1, 1]), [RENT]: rent, ...tags })).v.rev;
  assert.deepEqual(co(land), [388.8, 390, 380, 381.1]);      // American Homes 4 Rent
  assert.deepEqual(co({ ...land, [CUST]: income([2.1, 3.1, 2.6, 4.4]) }), [388.8, 390, 380, 381.1], "the fees beside it are not");      // Camden Property
  assert.deepEqual(co({ ...land, [CUST]: income([700, 710, 720, 730]) }), [700, 710, 720, 730], "a part of what its hotels bring in");
  assert.deepEqual(co({ ...land, [REV]: income([null, null, 400, 402]) }), [null, null, 400, 402], "its newest report has a total: rent is only most of it");      // Tanger
  assert.equal(co({}), undefined, "no buildings to let: a spare office"); assert.deepEqual(co({ [CUST]: income([0, 0, 0, 0]) }), [0, 0, 0, 0]);      // Allogene
  assert.deepEqual(co({ ...land, [RENT]: income([27, 30, 31, 30.7]), InterestIncomeExpenseNet: income([23, 22.6, 28, 28.8]), InterestAndDividendIncomeOperating: income([74, 78, 79, 80.4]) }), [74, 78, 79, 80.4], "a lender that also lets a few buildings");      // Ladder Capital
  assert.deepEqual(co({ ...land, [RENT]: [row(...Q[1], 2.1 * M, { accn: "x" })], [REV]: income([100, 101, 105, 103]).filter((r) => r.start !== Q[1][0]).concat(row(...Q[1], 101 * M, { filed: "2024-07-29" })) }), [100, 101, 105, 103], "rent named once, the total in every report");      // Acadia Realty
  const halved = [...income([15.5, 15.8, 16, null, 7.3, 7.3]), row(...q3, 7.1 * M), row("2024-01-01", "2024-09-30", 47.3 * M), row("2024-01-01", "2024-12-31", 62.7 * M, K), row("2025-01-01", "2025-06-30", 14.6 * M), row("2025-01-01", "2025-09-30", 21.7 * M)];
  assert.deepEqual(co({ ...land, [RENT]: [...ytd(2023, [15.4, 30.8, 46.2, 61.6]), ...halved, row(...Q[3], 1.5 * M, K)], [REV]: [row(...Q[2], 0.3 * M, K)] }).slice(-7), [15.5, 15.8, 16, 15.4, 7.3, 7.3, 7.1], "a tenant's fee under either name, before the rent halved");      // American Strategic Investment
  const less = (f) => [...[2022, 2023].flatMap((y) => ytd(y, [40, 80, 120, 160])), ...ytd(2024, [4, 8, 12, 16]), ...ytd(2025, [2, 4, 6])].map((r) => ({ ...r, val: r.val * f })); assert.deepEqual(co({ ...land, [RENT]: less(1), [REV]: less(1.5) }).slice(-3), [3, 3, 3], "most of its buildings are sold: the total is small too");      // Seritage
});
test("a bank's interest income and its other income are found under their other names", () => {
  assert.deepEqual(extract(file({ NetIncomeLoss: income([1, 1]), InterestRevenueExpenseNet: income([35.9, 48.7]), NoninterestIncome: income([8.3, 11.4]) })).v.rev, [44.2, 60.1]);      // Arrow Financial
  const parts = { [CUST]: income([0.5, 0.6]), RevenueNotFromContractWithCustomer: income([1.6, -0.3]), InterestIncomeExpenseNet: income([19.1, 18.4]) }, co = (o) => extract(file({ NetIncomeLoss: income([1, 1]), ...parts, ...o })).v.rev;
  assert.deepEqual(co({ InterestAndDividendIncomeOperating: income([31.1, 30.4]) }), [21.2, 18.7]);      // FVCBankcorp
  assert.deepEqual(co({ [REV]: income([5190, 5196]), [CUST]: income([5000, 5001]), RevenueNotFromContractWithCustomer: income([190, 195]) }), [5190, 5196], "not a bank: interest on the side is no part of its sales");      // Fiserv
});
test("which label has the total is decided report by report", () => {      // Sonoco: "Revenues" counted what its divisions sell each other, until it became the total in the report for 2024
  const years = (filed, accn) => (vals) => vals.map((x, i) => { const y = +filed.slice(0, 4) - 1 - i; return row(`${y}-01-01`, `${y}-12-31`, x * M, { ...K, filed, accn }); }), old = years("2025-02-10", "k24"), now = years("2026-02-10", "k25");
  const r = extract(file({ [CUST]: [...income([100, 101, 102, null, 108, 109]), row("2024-01-01", "2024-09-30", 303 * M), row(...q3, 110 * M), row("2025-01-01", "2025-09-30", 327 * M), ...old([406, 390, 380]), ...now([400, 370, 355])], [REV]: [...old([420, 404, 394]), ...now([440, 406, 390])],
    OperatingIncomeLoss: [...old([40, 39, 38]), ...now([44, 40, 39])], CostsAndExpenses: [...old([366, 351, 342]), ...now([396, 366, 351])] }));
  assert.deepEqual([on(r)["2024-12-31"], on(r)["2025-12-31"]], [103, 113]);
});
test("quarters are not estimated from a year on one footing and quarters on another", () => {      // James Hardie, fiscal 2026: only its newest report leaves out what it sold
  const r = extract(file({ [REV]: [row("2024-01-01", "2024-12-31", 400 * M, { ...K, filed: "2025-02-10" }), row(...Q[4], 104 * M), row(...Q[0], 90 * M, within("2025-03-31")), row(...Q[5], 95 * M), row(...Q[1], 78 * M, within("2025-06-30")), row("2025-01-01", "2025-06-30", 187 * M), row("2024-01-01", "2024-06-30", 157 * M, within("2025-06-30"))] })), v = on(r);
  assert.deepEqual([v["2024-03-31"], v["2024-06-30"], v["2024-09-30"], v["2024-12-31"], v["2025-03-31"], v["2025-06-30"]], [79, 78, null, null, 92, 95]);
  assert.equal(r.y.rev["2024"], 400); assert.equal(r.est?.rev, undefined);
});
test("a quarter filed on the new footing beats one worked out from an older year", () => {      // Sonoco, last quarter of 2023
  const ten = { ...K, filed: "2026-02-10", accn: "k25" }, vs = (y, vals, late) => vals.map((x, i) => { const [a, b] = [["01-01", "03-31"], ["04-01", "06-30"], ["07-01", "09-30"], ["01-01", "09-30"]][i]; return row(`${y}-${a}`, `${y}-${b}`, x * M, late ? within(`${late}-${b}`) : {}); });
  const yr = (y, x, o) => row(`${y}-01-01`, `${y}-12-31`, x * M, { ...K, ...o }), old = [...vs(2024, [100, 101, 102, 303]), yr(2024, 406, { filed: "2025-02-10", accn: "k24" }), ...vs(2025, [104, 105, 106, 315]), ...vs(2024, [100, 101, 102, 303], 2025)];
  const r = extract(file({ [CUST]: [...old, yr(2025, 345, ten), yr(2024, 330, ten), ...vs(2026, [88, 89, 90, 267]), ...vs(2025, [84, 85, 86, 255], 2026)], [REV]: [...[80, 81, 82, 87].map((x, i) => row(...Q[i], x * M, ten)), row(...Q[4], 84 * M, ten), row(...Q[5], 85 * M, ten), row(...q3, 86 * M, ten), row("2025-10-01", "2025-12-31", 90 * M, ten), yr(2025, 345, ten), yr(2024, 330, ten)] }));
  assert.deepEqual(r.v.rev, [80, 81, 82, 87, 84, 85, 86, 90, 88, 89, 90]);
});

// ---- share counts ----
const front = (f, list) => { f.facts.dei = { EntityCommonStockSharesOutstanding: { units: { shares: list.map(([end, n]) => ({ end, val: n * M, filed: plus(end, 8), form: "10-Q" })) } } }; return f; }, counts = (vals) => vals.map((x, i) => row(...Q[i], x * M));
test("a front page that counts one class of shares only does not pass for all of them", () => {      // Mobileye
  const BASIC = "WeightedAverageNumberOfSharesOutstandingBasic", co = (list) => extract(front(file({ NetIncomeLoss: income([7, 7, 7]), [SH]: counts([820, 821, 824]), [BASIC]: counts([817, 818, 824]) }, { ...UNITS, [BASIC]: "shares" }), list));
  const r = co([["2024-04-15", 244], ["2024-07-15", 252], ["2024-10-21", 252]]); assert.equal(r.so, undefined); assert.equal(r.v.sh.at(-1), 824);
  assert.equal(co([["2024-04-15", 818], ["2024-07-15", 819], ["2024-10-21", 500]]).so[0], 500);      // a count that has only just dropped is news
});
test("units held by a few partners are not a company's shares", () => {      // Regency Centers
  const LP = "WeightedAverageLimitedPartnershipUnitsOutstanding", co = (n) => extract(front(file({ NetIncomeLoss: income([128, 130, 126]), [PS]: [0.64, 0.65, 0.63].map((x, i) => row(...Q[i], x)), [LP]: counts([3.8, 3.8, 3.8]) }, { ...UNITS, [LP]: "shares" }), [["2024-10-21", n]]));
  assert.deepEqual(co(183).v.sh, [200, 200, 200]); assert.deepEqual(co(4).v.sh, [3.8, 3.8, 3.8]);
});
const COMMON = "NetIncomeLossAvailableToCommonStockholdersBasic", ALL = "CommonStockSharesOutstanding", BASIC = "WeightedAverageNumberOfSharesOutstandingBasic", KINDS = { ...UNITS, [ALL]: "shares", [BASIC]: "shares", SharesOutstanding: "shares" }, stock = (n, i = 3) => ({ [ALL]: [row(null, Q[i][1], n * M)] });
test("where the front page counts each kind of share on its own, the balance sheet has them all together", () => {      // Palantir, September 30, 2026: 2,409.153 million. The average also counts options
  const tags = { NetIncomeLoss: income([1, 1, 1, 1]), [SH]: counts([2550, 2560, 2570, 2573.9]) }, co = (o) => extract(file({ ...tags, ...o }, KINDS));
  assert.deepEqual(co(stock(2409.153)).so, [2409.153, "2024-12-31"]); assert.deepEqual(co({ SharesOutstanding: stock(2409.153)[ALL] }).so, [2409.153, "2024-12-31"]); assert.equal(co(stock(1200)).so, undefined, "one kind only"); assert.equal(co(stock(2409153)).so, undefined, "in thousands by mistake"); assert.equal(co(stock(2400, 2)).so, undefined, "of the quarter before"); assert.equal(co({}).so, undefined);
  const plain = (o) => co({ [SH]: counts([2650, 2660, 2670, 2680]), [BASIC]: counts([2380, 2390, 2400]), ...o }).so; assert.deepEqual(plain(stock(2409.153)), [2409.153, "2024-12-31"], "without options the average is lower"); assert.equal(plain({ [SH]: counts([198, 199, 200, 200.6]), [BASIC]: counts([192, 192, 192.9]), ...stock(170.6) }), undefined, "12% below it: one kind only");      // Trulieve
  assert.deepEqual(extract(front(file({ ...tags, ...stock(2409.153) }, KINDS), [["2025-01-20", 2412]])).so, [2412, "2025-01-20"], "one count on the front page is newer");
  assert.equal(extract(file({ NetIncomeLoss: income([1, 1, 1, 1]), ...stock(205) }, KINDS)).so, undefined, "nothing to compare it with"); assert.deepEqual(co({ [ALL]: [row(null, "2024-12-31", 2409.153 * M), row(null, "2024-12-31", 2410 * M, { filed: "2025-02-20" })] }).so, [2410, "2024-12-31"], "as last reported");
});
test("a company a large part of which belongs to owners without listed shares is marked, and whether its share count covers them", () => {
  const four = (x) => [x, x, x, x], co = (own, total, o = {}) => extract(file({ NetIncomeLoss: income(own), ProfitLoss: income(total), [SH]: counts(four(100)), [BASIC]: counts(four(99)), ...o }, KINDS));
  assert.equal(co(four(25), four(100)).others, "out"); assert.equal(co(four(90), four(100)).others, undefined, "a small part"); for (const odd of [[90, 90, 5, 90], [90, 90, 90, 5]]) assert.equal(co(odd, four(100)).others, undefined, "one odd quarter"); assert.equal(co(four(-25), four(-100)).others, "out", "of a loss");      // Interactive Brokers
  assert.equal(co(four(25), four(100), { [BASIC]: counts(four(40)) }).others, "in", "the average allows for all of them");      // TPG
  assert.equal(co(four(25), four(100), { [BASIC]: counts([99, 99, 99]) }).others, "out", "no plain average for the last quarter"); assert.equal(co(four(100), four(104), { [COMMON]: income(four(70)) }).others, undefined, "preferred dividends"); assert.equal(co([30, 30, 100, 100], four(100)).others, undefined, "all shares are listed since"); assert.equal(co([100, 100, 25, 25], four(100)).others, "out", "listed only since");
  const loss = co([25, 25, 25, -25], [100, 100, 100, -100], { [BASIC]: counts([39, 40, 40, 40]), [SH]: counts([100, 100, 102, 40]) }); assert.equal(loss.others, "in"); assert.deepEqual(loss.so, [102, "2024-09-30"], "with a loss the average leaves them out");
  const all = co(four(25), four(100), stock(461)); assert.equal(all.others, "in"); assert.deepEqual(all.so, [461, "2024-12-31"]); assert.equal(co(four(25), four(100), stock(99)).others, "out", "the balance sheet counts the listed ones");      // Symbotic
  const qsr = co(four(25), four(100), { [BASIC]: counts(four(76)), ...stock(76.3) }); assert.equal(qsr.others, "in"); assert.equal(qsr.so, undefined, "the balance sheet counts the listed ones, the average all");      // Restaurant Brands
  const eq = (own, whole) => co(four(100), four(100), { StockholdersEquity: [row(null, "2024-12-31", own * M)], StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest: [row(null, "2024-12-31", whole * M)] }).others; assert.equal(eq(50, 100), "out"); assert.equal(eq(95, 100), undefined);
  assert.equal(extract(front(file({ NetIncomeLoss: income(four(25)), ProfitLoss: income(four(100)), [SH]: counts(four(100)) }, KINDS), [["2025-01-20", 101]])).others, undefined, "one count on the front page: others own parts of its subsidiaries");      // Freeport-McMoRan
});
test("a share count found by hand stands in where the reports have none, and follows the company's share splits", () => {
  const sh = [100, 100, 100].map((x, i) => row(...Q[i], x * M)), tags = { NetIncomeLoss: income([1, 1, 1, 1, 1]), [SH]: [...sh, row(...Q[0], 400 * M, { filed: "2025-04-30" }), row(...Q[4], 404 * M, { filed: "2025-04-30" })] }, co = (hand, list) => { const f = file(tags, UNITS); return extract(list ? front(f, list) : f, {}, hand).so; };
  assert.deepEqual(co([500, "2024-11-05"]), [2000, "2024-11-05"]); assert.deepEqual(co([500, "2024-11-05", 1]), [2000, "2024-11-05", 1]); assert.deepEqual(co([2010, "2025-05-06"]), [2010, "2025-05-06"], "counted after the split");
  assert.deepEqual(co([500, "2024-11-05"], [["2025-04-22", 2020]]), [2020, "2025-04-22"], "a newer count"); assert.deepEqual(co([500, "2024-11-05"], [["2025-04-22", 405]]), [2000, "2024-11-05"], "of the listed shares only");      // Blackstone
});

// ---- cash flow lines ----
const PPE = "PaymentsToAcquirePropertyPlantAndEquipment", CASH = "NetCashProvidedByUsedInOperatingActivities", ytd = (y, vals, o = {}) => vals.map((x, i) => (x == null ? null : row(`${y}-01-01`, `${y}-${["03-31", "06-30", "09-30", "12-31"][i]}`, x * M, { ...(i === 3 && K), ...o }))).filter(Boolean);
test("a quarter is not worked out from two totals when the line was restated in between", () => {      // Honeywell, summer of 2025: the report leaves out the business it split off
  const ago = (x) => row("2024-01-01", "2024-09-30", x * M, within("2025-09-30")), quarter = (i, y, x, o) => row(`${y}-${["01-01", "04-01", "07-01"][i]}`, `${y}-${["03-31", "06-30", "09-30"][i]}`, x * M, o);
  const r = extract(file({ [REV]: [...[100, 101, 102].map((x, i) => quarter(i, 2024, x)), ...ytd(2024, [null, 201, 303, 406]), quarter(0, 2025, 104), quarter(1, 2025, 106), ...ytd(2025, [null, 210, 170]), quarter(2, 2025, 60), quarter(2, 2024, 56, within("2025-09-30")), ago(160)],
    [PPE]: [...ytd(2024, [10, 20, 30, 40]), ...ytd(2025, [11, 23, 17]), ago(16)], [CASH]: [...ytd(2024, [20, 41, 63, 84]), ...ytd(2025, [22, 45, 69]), ago(63)] }));
  assert.equal(on(r)["2025-09-30"], 60); assert.equal(on(r, "cx")["2025-06-30"], 12); assert.equal(on(r, "cx")["2025-09-30"], null); assert.equal(on(r, "ocf")["2025-09-30"], 24); assert.equal(r.y.cx["2025.3"], 17);
});
test("software counts as capital spending in annual reports too, where quarterly reports have one figure for both", () => {      // Intuit
  const co = (year23, year24, nine24) => { const r = extract(file({ [REV]: income([1000, 1000, 1000, 1000]), [PPE]: [...ytd(2023, [20, 50, 90, year23]), ...ytd(2024, [33, 64, nine24, year24])], PaymentsToDevelopSoftware: [...ytd(2023, [null, null, null, 30]), ...ytd(2024, [null, null, null, 40])] })); return [on(r, "cx")["2023-12-31"], on(r, "cx")["2024-12-31"]]; };
  assert.deepEqual(co(95, 84, 99), [35, 25]); assert.deepEqual(co(120, 130, 99), [30, 31]);
});
test("capital spending below nothing is not shown, unless it is a rounding matter", () => {      // Regions Financial, Hartford, Lennar
  const co = (vals, rev) => { const r = extract(file({ [REV]: [...income([rev, rev, rev, rev]), row("2024-01-01", "2024-12-31", 4 * rev * M, K)], [PPE]: ytd(2024, vals) })); return [r.v.cx, r.y.cx?.["2024"]]; };
  assert.deepEqual(co([60, 120, 200, 155], 1000), [[60, 60, 80, null], 155]); assert.deepEqual(co([31, -84, 90, 120], 1000)[0], [31, 29.5, 29.5, 30]); assert.deepEqual(co([20, 49, 41, 60], 8000)[0], [20, 29, -8, 19]);
});
test("a loss per share filed without its minus sign is a loss", () => {      // Perpetua Resources, 2022; Purple, 2023 and 2025
  const r = extract(file({ NetIncomeLoss: [...income([-10, -12, -11]), row("2024-01-01", "2024-12-31", -45 * M, K)], [SH]: [...[0, 1, 2].map((i) => row(...Q[i], 100 * M)), row("2024-01-01", "2024-12-31", 100 * M, K)], [PS]: [row(...Q[0], 0.1), row(...Q[1], 0.12), row(...Q[2], -0.11), row("2024-01-01", "2024-12-31", 0.45, K)] }, UNITS));
  assert.deepEqual(r.v.eps.slice(0, 3), [-0.1, -0.12, -0.11]); assert.equal(r.v.eps[3], -0.12); assert.equal(r.y.eps[2024], -0.45);
  const gain = extract(file({ NetIncomeLoss: income([10, 10]), [SH]: [0, 1].map((i) => row(...Q[i], 100 * M)), [PS]: [0, 1].map((i) => row(...Q[i], -0.1)) }, UNITS)); assert.deepEqual(gain.v.eps, [-0.1, -0.1], "a profit can still be a loss for shareholders, after preferred dividends");
});
test("a figure per share that does not fit profit and share count gives way to the one another report has", () => {      // Weyerhaeuser, June 2024: 0.24, and 0.04 in the report a year later
  const eps = (first, later, profit = 24) => extract(file({ NetIncomeLoss: income([profit, 25]), [SH]: [0, 1].map((i) => row(...Q[i], 100 * M)), [PS]: [row(...Q[0], first), row(...Q[0], later, { filed: "2025-04-30" }), row(...Q[1], 0.25)] }, UNITS)).v.eps[0];
  assert.equal(eps(0.24, 0.04), 0.24); assert.equal(eps(0.24, 0.2), 0.2, "a small change is a change"); assert.equal(eps(0.1, 0.1), 0.1, "the rest went to preferred shares"); assert.equal(eps(0.5, 0.1), 0.1, "neither fits: the later one counts"); assert.equal(eps(-0.24, 0.24, -24), -0.24);
  const common = extract(file({ NetIncomeLoss: income([-81, -90]), NetIncomeLossAvailableToCommonStockholdersDiluted: income([-604, -90]), [SH]: [0, 1].map((i) => row(...Q[i], 1680 * M)), [PS]: [row(...Q[0], -0.05), row(...Q[0], -0.36, { filed: "2025-04-30" }), row(...Q[1], -0.05)] }, UNITS)).v.eps[0]; assert.equal(common, -0.36, "it fits what is left for ordinary shareholders");      // Lucid, 2022
  const twice = extract(file({ NetIncomeLoss: income([50, 50]), [SH]: [0, 1].map((i) => row(...Q[i], 100 * M)), [PS]: [row(...Q[0], 0.5), row(...Q[0], 0.2, { filed: "2025-04-30" }), row(...Q[0], 0.2, { filed: "2026-04-30" }), row(...Q[1], 0.2)] }, UNITS)).v.eps[0]; assert.equal(twice, 0.2, "filed again and again it is no typing error");
});
test("a year's loss per share without its minus sign is found where only the profit with outside owners is filed", () => {      // Ivanhoe Electric, 2022: 160 million lost, 150 of them by its own shareholders
  const r = extract(file({ NetIncomeLoss: income([-30, -40, -40]), ProfitLoss: [...income([-32, -43, -43]), row("2024-01-01", "2024-12-31", -160 * M, K)], [SH]: [...[0, 1, 2].map((i) => row(...Q[i], 78 * M)), row("2024-01-01", "2024-12-31", 78.5 * M, K)], [PS]: [row(...Q[0], -0.38), row(...Q[1], -0.51), row(...Q[2], -0.51), row("2024-01-01", "2024-12-31", 1.91, K)] }, UNITS)); assert.equal(r.y.eps[2024], -1.91); assert.ok(r.v.eps[3] < 0);
});
test("a half year filed with the whole year's figure is not a half year", () => {      // Ethan Allen, fiscal 2022
  const r = extract(file({ NetIncomeLoss: income([1, 1, 1, 1]), Revenues: [...income([182, 208, 198]), row("2024-01-01", "2024-06-30", 390 * M), row("2024-01-01", "2024-09-30", 588 * M), row("2024-01-01", "2024-12-31", 818 * M, K), row("2024-07-01", "2024-12-31", 818 * M, K)] })); assert.deepEqual(r.v.rev, [182, 208, 198, 230]);
  const young = extract(file({ NetIncomeLoss: income([null, null, 1, 1]), Revenues: [row(...Q[2], 300 * M), row("2024-07-01", "2024-12-31", 818 * M, K), row("2024-01-01", "2024-12-31", 818 * M, K)] })); assert.equal(at(young, "2024-12-31").rev, 518, "unless the company began in the middle of the year");
});
const covers = (f, list) => { f.facts.dei.EntityCommonStockSharesOutstanding = { units: { shares: list.map(([filed, val]) => ({ end: plus(filed, -5), val: val * M, filed, form: "10-Q" })) } }; return f; }, FILED = Q.map(([, end]) => plus(end, 30)), six = (f) => [0, 1, 2, 3, 4, 5].map(f);
test("one mistyped share count is not a stock split when the count on the front pages stays the same", () => {      // HCI Group, 2025; Granite, 2022
  const make = (front, more = []) => extract(covers(file({ NetIncomeLoss: income(six(() => 10)), [SH]: [...six((i) => row(...Q[i], 10 * M)), row(...Q[0], 1 * M, { filed: FILED[4] }), ...more], [PS]: six((i) => row(...Q[i], 1)) }, UNITS), six((i) => [FILED[i], front[i]]))).v;
  let v = make([10, 10, 10, 10, 10, 10]); assert.deepEqual([v.sh.slice(1), v.eps.slice(1)], [[10, 10, 10, 10, 10], [1, 1, 1, 1, 1]]);
  v = make([10, 10, 10, 10, 1, 1]); assert.deepEqual([v.sh.slice(1, 4), v.eps.slice(1, 4)], [[1, 1, 1], [10, 10, 10]], "a split that shows on the front page is one");
  v = make([10, 10, 10, 10, 0.9, 9]); assert.equal(v.sh[3], 1, "and stays one when many new shares are sold right after it");      // ZeroStack, 2025
});
test("without front pages the counts of the reports' own quarters tell a typing error from a split", () => {      // EchoStar, 2024
  const make = (own) => extract(file({ NetIncomeLoss: income(six(() => 10)), [SH]: [...six((i) => row(...Q[i], own[i] * M)), row(...Q[0], 5 * M, { filed: FILED[4] })] }, UNITS)).v.sh;
  assert.deepEqual(make([10, 10, 10, 10, 10, 10]).slice(1), [10, 10, 10, 10, 10]); assert.deepEqual(make([10, 10, 10, 10, 5, 5]), [5, 5, 5, 5, 5, 5]);
});
test("reports that already count in new shares are not converted again", () => {      // Starz, 2025: 14 to 1 in one report, 14.15 to 1 in the report before it
  const r = extract(file({ NetIncomeLoss: income(six(() => 10)), [SH]: [row(...Q[0], 140 * M), row(...Q[1], 141.5 * M), row(...Q[2], 142.8 * M), row(...Q[3], 144.2 * M), row(...Q[1], 10 * M, { filed: FILED[5] }), row(...Q[5], 10 * M), row(...Q[4], 10 * M, { filed: FILED[5] }), row(...Q[0], 10 * M, { filed: "2026-02-26" })] }, UNITS)); assert.deepEqual(r.v.sh, [10, 10, 10.2, 10.3, 10, 10]);
});
test("a split at an uneven ratio counts when the front page moves by the same ratio", () => {      // Forward Industries, 2024: 10.061 million became 1.101 million
  const make = (after) => extract(covers(file({ NetIncomeLoss: income(six(() => -1)), [SH]: [...[0, 1, 2, 3].map((i) => row(...Q[i], 10.061 * M)), ...[4, 5].map((i) => row(...Q[i], 1.101 * M)), row(...Q[0], 1.101 * M, { filed: FILED[4] })], [PS]: [...[0, 1, 2, 3].map((i) => row(...Q[i], -0.1)), ...[4, 5].map((i) => row(...Q[i], -0.91))] }, UNITS), six((i) => [FILED[i], i < 4 ? 10.061 : after]))).v;
  const v = make(1.101); assert.deepEqual(v.sh, [1.101, 1.101, 1.101, 1.101, 1.101, 1.101]); assert.equal(v.eps[2], -0.9138); assert.equal(make(3).sh[2], 10.061);
});
test("a front page count typed in thousands is not a split", () => {      // Suburban Propane, 2021
  const r = extract(covers(file({ NetIncomeLoss: income(six(() => 10)), [SH]: [...six((i) => row(...Q[i], (62 + i) * M)), row(...Q[0], 62 * 1e3, { filed: FILED[4] }), row(...Q[0], 62 * M, { filed: "2025-08-30" })], [PS]: six((i) => row(...Q[i], 0.16)) }, UNITS), [...six((i) => [FILED[i], i === 4 ? 0.0625 : 62.5]), ["2025-08-30", 62.51]])); assert.deepEqual(r.v.sh, [62, 63, 64, 65, 66, 67]); assert.deepEqual(r.v.eps, [0.16, 0.16, 0.16, 0.16, 0.16, 0.16]);
});
const steady = (o = {}) => file({ NetIncomeLoss: [...income([100, 100, 100]), row("2024-01-01", "2024-12-31", 400 * M, K)], [SH]: [...[0, 1, 2].map((i) => row(...Q[i], 100 * M)), row("2024-01-01", "2024-12-31", 100 * M, K)], ...o }, UNITS);
test("a payment to preferred shareholders in one quarter does not spill over into the fourth", () => {      // Prairie Operating, 2025; Freshworks, 2021
  const r = extract(steady({ [PS]: [row(...Q[0], 1), row(...Q[1], -2), row(...Q[2], 1), row("2024-01-01", "2024-12-31", 1.02, K)] })); assert.deepEqual(r.v.eps, [1, -2, 1, 1]);
});
test("the year's earnings per share filed under the fourth quarter's dates are not the quarter's", () => {      // AZZ, fiscal 2023
  const r = extract(steady({ NetIncomeLossAvailableToCommonStockholdersBasic: [row(...Q[3], 380 * M, K), row("2024-01-01", "2024-12-31", 380 * M, K)], [PS]: [...[0, 1, 2].map((i) => row(...Q[i], 0.95)), row(...Q[3], 3.8, K), row("2024-01-01", "2024-12-31", 3.8, K)] })); assert.deepEqual(r.v.eps, [0.95, 0.95, 0.95, 0.95]);
});
test("a loss without its minus sign is found when the loss for ordinary shareholders lacks it too", () => {      // Purple, 2024
  const r = extract(file({ NetIncomeLoss: income([-50, -50]), NetIncomeLossAvailableToCommonStockholdersBasic: income([50, -50]), [SH]: [0, 1].map((i) => row(...Q[i], 100 * M)), [PS]: [row(...Q[0], 0.5), row(...Q[1], -0.5)] }, UNITS)); assert.deepEqual(r.v.eps, [-0.5, -0.5]);
});
test("a count that swings between two ways of counting is not a split", () => {      // Finance of America, 2022: 63 or 188 million shares, with or without what its partners can swap for shares
  const own = [189, 63, 63, 63, 188, 188], r = extract(file({ NetIncomeLoss: income(six(() => -100)), [SH]: [...six((i) => row(...Q[i], own[i] * M)), row(...Q[1], 189 * M, { filed: FILED[5] })] }, UNITS)); assert.deepEqual(r.v.sh, [189, 189, 63, 63, 188, 188]);
});
test("a split keeps its exact ratio when one of the counts filed again is a little off", () => {      // Rigel, 2024
  const r = extract(covers(file({ NetIncomeLoss: income(six(() => 1)), [SH]: [...[0, 1, 2, 3].map((i) => row(...Q[i], 170 * M)), ...[4, 5].map((i) => row(...Q[i], 17 * M)), row(...Q[0], 17.2 * M, { filed: FILED[4] }), row(...Q[1], 17 * M, { filed: FILED[5] })] }, UNITS), six((i) => [FILED[i], i < 4 ? 175 : 17.6]))); assert.deepEqual(r.v.sh.slice(2), [17, 17, 17, 17]);
});
test("rounding in earnings per share is not taken for preferred dividends", () => {      // Timken, 2015, whose year was restated later; Pegasystems, 2016
  const r = extract(file({ NetIncomeLoss: [...income([-135.2, 36.7, 63.4]), row("2024-01-01", "2024-09-30", -35.1 * M), row("2024-01-01", "2024-12-31", -70.8 * M, K)], [SH]: [87.671, 86.157, 84.146].map((s, i) => row(...Q[i], s * M)).concat(row("2024-01-01", "2024-12-31", 85.6 * M, K)), [PS]: [row(...Q[0], -1.54), row(...Q[1], 0.43), row(...Q[2], 0.75), row("2024-01-01", "2024-12-31", 2.21, { ...K, filed: "2026-02-15" })] }, UNITS)); assert.ok(Math.abs(r.v.eps[3] + 0.43) < 0.02, String(r.v.eps[3]));
});
test("a profit for shareholders stays one in a year when outside owners lost about twice as much", () => {      // MDU Resources, 2016: 67 million lost in all, 64 million earned for its own shareholders
  const r = extract(file({ NetIncomeLoss: income([25, -20, 30, 29]), ProfitLoss: [...income([-5, -60, 10, -12]), row("2024-01-01", "2024-12-31", -67.3 * M, K)], NetIncomeLossAvailableToCommonStockholdersBasic: [row("2024-01-01", "2024-12-31", 63.7 * M, K)], [SH]: [...[0, 1, 2].map((i) => row(...Q[i], 195 * M)), row("2024-01-01", "2024-12-31", 195 * M, K)], [PS]: [row(...Q[0], 0.13), row(...Q[1], -0.1), row(...Q[2], 0.15), row("2024-01-01", "2024-12-31", 0.33, K)] }, UNITS)); assert.equal(r.y.eps[2024], 0.33);
});
test("the year's figure tells when part of the fourth quarter's profit went elsewhere, but not the other way round", () => {
  const four = (ni, eps, year, sh = [57, 57.5, 58, 58]) => extract(file({ NetIncomeLoss: [...income(ni.slice(0, 3)), row("2024-01-01", "2024-12-31", (ni[0] + ni[1] + ni[2] + ni[3]) * M, K)], [SH]: [...[0, 1, 2].map((i) => row(...Q[i], sh[i] * M)), row("2024-01-01", "2024-12-31", ((sh[0] + sh[1] + sh[2] + sh[3]) / 4) * M, K)], [PS]: [...eps.map((x, i) => row(...Q[i], x)), row("2024-01-01", "2024-12-31", year, K)] }, UNITS)).v.eps[3];
  assert.ok(Math.abs(four([382, 404, 461, 468], [4.87, 6.97, 7.96], 25.62) - 5.82) < 0.15, "TransDigm, 2024: a special dividend");
  assert.equal(four([-214, 92, 1735, 303], [-0.17, 0.07, 1.26], 1.44, [1264, 1267, 1400, 1354]), 0.2238, "Carnival, 2024: interest on notes that count as shares is added back for the year, not for the quarter");
});
test("quarters that count outside owners' share of the profit still give a sensible fourth quarter", () => {      // Acadia Realty, 2015: the year is for its own shareholders only
  const r = extract(file({ NetIncomeLoss: [row("2024-01-01", "2024-12-31", 65.7 * M, K)], ProfitLoss: [...income([38.5, 85.5, 18.1]), row("2024-01-01", "2024-12-31", 150 * M, K)], [SH]: [...[68.4, 68.9, 69].map((s, i) => row(...Q[i], s * M)), row("2024-01-01", "2024-12-31", 68.9 * M, K)], [PS]: [row(...Q[0], 0.24), row(...Q[1], 0.38), row(...Q[2], 0.2), row("2024-01-01", "2024-12-31", 0.94, K)] }, UNITS)); assert.ok(Math.abs(r.v.eps[3] - 0.12) < 0.02, String(r.v.eps[3]));
});
const round4 = (x) => Math.round(x * 1e4) / 1e4, yearly = (eps, sh, ni) => ({ [PS]: [row("2024-01-01", "2024-12-31", eps, K)], [SH]: [row("2024-01-01", "2024-12-31", sh * M, K)], NetIncomeLoss: [row("2024-01-01", "2024-12-31", ni * M, K)] });
const five = (ni, sh, eps, y, last = row("2025-01-01", "2025-03-31", 0)) => { const at = (i) => (i < 3 ? Q[i] : [last.start, last.end]), four = [0, 1, 2, 3], nine = ni[0] + ni[1] + ni[2]; return extract(file({
  NetIncomeLoss: [...four.map((i) => row(...at(i), ni[i] * M, i < 3 ? {} : { filed: "2025-05-05" })), row("2024-01-01", "2024-09-30", nine * M), ...y.NetIncomeLoss], [SH]: [...four.map((i) => row(...at(i), sh[i] * M, i < 3 ? {} : { filed: "2025-05-05" })), ...y[SH]], [PS]: [...four.map((i) => row(...at(i), eps[i], i < 3 ? {} : { filed: "2025-05-05" })), ...y[PS]] }, UNITS)); };
test("the fourth quarter's share count in the year a company goes public", () => {      // the year's average, 190, says little about its last quarter
  const r = five([10, 10, 10, 10], [50, 150, 278, 280], [0.2, 0.07, 0.04, 0.04], yearly(0.21, 190, 40)); assert.equal(r.v.sh[3], 282);
});
test("what early investors got before the listing is not taken off the first quarter after it", () => {      // Freshworks, 2021
  const r = five([-2, -7, -107, -49], [77, 78, 96, 278], [-0.03, -7.79, -24.72, -0.18], yearly(-21.73, 131, -191)); assert.equal(r.v.sh[3], 273); assert.equal(r.v.eps[3], -0.2747);
  const cents = five([-2, -7, -107, -49], [233, 78, 96, 278], [-0.01, -7.79, -24.72, -0.18], yearly(-21.73, 131, -191)); assert.equal(cents.v.eps[3], round4(-75 / cents.v.sh[3]), "a cent on 278 million shares is rounding");
});
test("a count that swings between two ways of counting leaves the year's earnings per share to go by", () => {      // Excelerate Energy, 2023: 26 or 108 million shares
  const r = five([6.84, 5.97, 13.89, 6.32], [26.27, 26.266, 108.296, 26.182], [0.26, 0.23, 0.4, 0.24], yearly(1.11, 108.3, 30.41)); assert.equal(r.v.eps[3], 0.22);
});
test("a share of profit for partners who can swap for shares is counted in the fourth quarter as in its neighbours", () => {      // Maravai, 2021
  const r = five([23.1, 49.14, 53.96, 66.86], [96.673, 112.28, 258.028, 255.287], [0.24, 0.44, 0.44, 0.5], yearly(1.56, 256.7, 182.03)); assert.ok(Math.abs(r.v.eps[3] - 0.45) < 0.011, String(r.v.eps[3]));
});
test("profit is the part that belongs to the company's own shareholders, also where only the total is filed under the usual name", () => {      // Freeport-McMoRan, 2021
  const r = extract(file({ NetIncomeLoss: income([80, 90]), ProfitLoss: income([100, 115, 130, 150]), [COMMON]: income([80, 90, 101, 118]) })); assert.deepEqual(r.v.ni, [80, 90, 101, 118]);
  assert.deepEqual(extract(file({ ProfitLoss: income([100, 115, 130]), [COMMON]: income([20, 24, 27]) })).v.ni, [20, 24, 27], "Interactive Brokers: never filed under the usual name");
});
test("a dividend for preferred shareholders does not lower the profit where the usual name is missing", () => {      // Occidental
  const r = extract(file({ NetIncomeLoss: income([100, 110]), ProfitLoss: income([100, 110, 120, 130]), [COMMON]: income([80, 90, 100, 110]) })); assert.deepEqual(r.v.ni, [100, 110, 120, 130]);
});
const PRE = "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest", cum = (vals, year = 2024, o = {}) => vals.map((v, i) => (v == null ? null : row(`${year}-01-01`, [`${year}-03-31`, `${year}-06-30`, `${year}-09-30`, `${year}-12-31`][i], v * M, { ...(i === 3 && K), ...o }))).filter(Boolean), again = (rows) => rows.map((r) => ({ ...r, val: -r.val, filed: plus(r.filed, 365), accn: r.accn + "b" }));
test("a loss repeated a year later without its minus sign stays a loss", () => {      // Cinemark, 2022
  const quarters = income([-74, -73.4, -24.5]), sums = cum([null, -147.4, -171.9]), r = extract(file({ NetIncomeLoss: [...quarters, ...sums, ...again([...quarters, ...sums]), ...cum([null, null, null, -271.2])] })); assert.deepEqual(r.v.ni, [-74, -73.4, -24.5, -99.3]);
});
test("a year's loss filed as a profit in the newest annual report stays a loss", () => {      // Kymera, 2025
  const year = cum([null, null, null, -300]), r = extract(file({ NetIncomeLoss: [...income([-70, -75, -75]), ...cum([null, null, -220]), ...year, ...again(year)] })); assert.deepEqual(r.v.ni, [-70, -75, -75, -80]);
});
test("a running total of cash repeated with a stray minus sign", () => {      // Starbucks, first half of 2023
  const half = cum([null, 2360]), r = extract(file({ NetIncomeLoss: income([1, 1, 1, 1]), NetCashProvidedByUsedInOperatingActivities: [...cum([1600, null, 3600, 6000]), ...half, ...again(half)] })); assert.deepEqual(r.v.ocf, [1600, 760, 1240, 2400]);
});
test("a tax bill or a tax credit is told from what is left of the profit", () => {
  const tax = income([20, -5]), r = extract(file({ NetIncomeLoss: income([80, -45]), [PRE]: income([100, -50]), IncomeTaxExpenseBenefit: [...tax, ...again(tax)] })); assert.deepEqual(r.v.tax, [20, -5]);
});
test("a sign put right in a later report is taken over", () => {      // Cinemark, first quarter of 2023: a small loss in a good year; IMAX, 2022
  const first = income([3.1]), r = extract(file({ NetIncomeLoss: [...first, ...again(first), ...income([null, 119.1, 90.2]), ...cum([null, 116, 206.2, 188.2])], ProfitLoss: income([-2.5, 119.8, 91]) })); assert.deepEqual(r.v.ni, [-3.1, 119.1, 90.2, -18]);
});
test("cash from operations gets the sign that explains the change in cash", () => {      // PVH, 2022; Reinsurance Group of America files every quarterly report this way
  const r = extract(file({ NetIncomeLoss: income([1, 1, 1, 1]), NetCashProvidedByUsedInOperatingActivities: cum([303.4, 163.1, 275.7, 39.2]), NetCashProvidedByUsedInInvestingActivities: cum([-50, -100, -150, -200]), NetCashProvidedByUsedInFinancingActivities: cum([-100, -200, -250, -300]),
    CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalentsPeriodIncreaseDecreaseIncludingExchangeRateEffect: cum([-460.4, -473.1, -690.7, -470.8]), EffectOfExchangeRateOnCashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents: cum([-7, -10, -15, -10]) }));
  assert.deepEqual(r.v.ocf, [-303.4, 140.3, -112.6, 314.9]);
});
test("pay in shares is a cost, whatever its sign in the newest report", () => {
  const pay = income([6, 7]), r = extract(file({ NetIncomeLoss: income([1, 1]), ShareBasedCompensation: [...pay, ...again(pay)] })); assert.deepEqual(r.v.sbc, [6, 7]);
});
test("quarters repeated with the wrong sign more often than not are told from the running total", () => {      // Trump Media, 2022
  const wrong = [...income([null, null, null, null, 3.19, 3.479]), ...cum([null, 6.669], 2025)], r = extract(file({ NetIncomeLoss: income(six(() => -1)), OperatingIncomeLoss: [...again(wrong), ...wrong, ...wrong.map((r) => ({ ...r, filed: plus(r.filed, 700), accn: r.accn + "c" })), ...cum([null, null, null, -23.247], 2025)] })); assert.deepEqual(r.v.oi.slice(4), [-3.19, -3.479]);
});
test("earnings per share restated in a merger are not a split when the share counts say otherwise", () => {      // EchoStar and DISH, 2024
  const own = [100, 100, 100, 100, 300, 300], r = extract(file({ NetIncomeLoss: income(six(() => 50)), [SH]: [...six((i) => row(...Q[i], own[i] * (i < 4 ? M : 1e3))), ...[0, 1].map((i) => row(...Q[i], 100 * M, { filed: FILED[i + 4] }))], [PS]: [...six((i) => row(...Q[i], 0.5)), row(...Q[0], 5, { filed: FILED[4] }), row(...Q[1], 1, { filed: FILED[5] })] }, UNITS)); assert.deepEqual(r.v.sh, own);
});
test("a share count that was tiny before many new shares were sold is no typing error", () => {      // QXO, 2024; BitMine, 2025
  const own = [2, 2, 2, 2, 300, 600], make = (front) => { const f = file({ NetIncomeLoss: income([-1, -1, -1, -1, -30, -60]), [SH]: six((i) => row(...Q[i], own[i] * M)), [PS]: six((i) => row(...Q[i], i < 4 ? -0.5 : -0.1)) }, UNITS); return extract(covers(f, six((i) => [FILED[i], front[i]]).filter(([, x]) => x))).v; };
  assert.deepEqual(make([2, 2, 2, 2, 400, 620]).sh, own); assert.deepEqual(make([null, null, 2, 2, 400, 620]).sh, own, "also in the quarters before its first front page");      // Nakamoto, 2023
  const year = file({ NetIncomeLoss: income([-1, -1, -1, -1, -30, -60]), [SH]: [...[0, 1, 2, 4, 5].map((i) => row(...Q[i], own[i] * M)), row("2024-01-01", "2024-12-31", 2 * M, { ...K, filed: "2025-04-10" })] }, UNITS); assert.deepEqual(extract(covers(year, [[FILED[0], 2], [FILED[1], 2], [FILED[2], 2], [FILED[4], 400], [FILED[5], 620]])).v.sh.slice(0, 4), [2, 2, 2, 2], "and so for the fourth quarter, from the year's average");
});
test("a share count a thousand times larger after a merger is right when earnings per share fit it", () => {      // Strive, 2026: 0.1 million shares before the merger, 61.6 and 75.3 million after it, and no front page counts
  const own = [0.11, 0.111, 0.11, 0.115, 61.63, 75.276], ni = [-1.4, -1.7, -1.3, -1.6, -265.906, -257.603], eps = [-12.73, -15.32, -11.82, -13.91, -4.53, -3.77], make = (told) => extract(file({ NetIncomeLoss: income(ni), [SH]: six((i) => row(...Q[i], own[i] * M)), [PS]: six((i) => row(...Q[i], eps[i])).filter((_, i) => told(i)) }, UNITS)).v;
  assert.deepEqual(make(() => true).sh, own); assert.deepEqual(make((i) => i !== 4).sh, own, "a quarter without earnings per share goes by the one after it");      // Canton Strategic, June 2026
});
test("an investment company's earnings per share are its whole profit, not only its investment income", () => {      // Main Street Capital, 2024
  const year = (x) => row("2024-01-01", "2024-12-31", x, K), r = extract(file({ NetIncomeLoss: [...income([125, 119, 90]), year(434 * M)], GrossInvestmentIncomeOperating: [...income([130, 132, 136]), year(536 * M)], NetInvestmentIncome: [...income([102, 97, 95]), year(393 * M)], [SH]: [...[0, 1, 2].map((i) => row(...Q[i], 100 * M)), year(100 * M)], [PS]: [row(...Q[0], 1.02), row(...Q[1], 0.97), row(...Q[2], 0.9), year(3.93)] }, UNITS));
  assert.deepEqual(r.v.eps, [1.25, 1.19, 0.9, 1]); assert.equal(r.y.eps[2024], 4.34);
  const preferred = extract(file({ NetIncomeLoss: income([125, 119]), NetIncomeLossAvailableToCommonStockholdersBasic: income([100, 95]), GrossInvestmentIncomeOperating: income([130, 132]), [SH]: [0, 1].map((i) => row(...Q[i], 100 * M)), [PS]: [row(...Q[0], 1), row(...Q[1], 0.95)] }, UNITS)); assert.deepEqual(preferred.v.eps, [1, 0.95], "what preferred shareholders get is left out");      // Prospect Capital
});
test("without front pages a split is dated by the count each report gives for its own period", () => {      // Strive, 2026: 20 to 1 in February, but the only earlier count filed again is in the November report
  const own = [100, 100, 5, 5, 5.2, 5.5], r = extract(file({ NetIncomeLoss: income(six(() => 10)), [SH]: [...six((i) => row(...Q[i], own[i] * M)), row(...Q[1], 5 * M, { filed: FILED[5] })] }, UNITS)); assert.deepEqual(r.v.sh, [5, 5, 5, 5, 5.2, 5.5]);
});
test("the front page says more about a share count than earnings per share, which can be typed in cents", () => {      // National Beverage, October 2021: 93,640 shares, and 42 a share
  const own = [93.6, 93.6, 93.6, 93.6, 93.6, 93.6], r = extract(covers(file({ NetIncomeLoss: income(six(() => 39)), [SH]: six((i) => row(...Q[i], own[i] * (i === 2 ? 1e3 : M))), [PS]: six((i) => row(...Q[i], i === 2 ? 42 : 0.42)) }, UNITS), six((i) => [FILED[i], 93.4]))); assert.deepEqual(r.v.sh, own); assert.ok(Math.abs(r.v.eps[2] - 0.4167) < 0.001, String(r.v.eps[2]));
});
test("a count a hundred times today's is not believed, whatever the front page says", () => {      // American Bitcoin, 2022, after a split read wrongly
  const own = [20000, 20000, 20, 20, 20, 20], r = extract(covers(file({ NetIncomeLoss: income(six(() => 1)), [SH]: six((i) => row(...Q[i], own[i] * M)) }, UNITS), six((i) => [FILED[i], own[i]]))); assert.deepEqual(r.v.sh, [20, 20, 20, 20, 20, 20]);
});
test("figures per share from before a listing, when a parent held a few shares, are left out", () => {      // Loar and Centuri, 2023: 204 and 1,000 shares
  const own = [0.0002, 0.0002, 0.0002, 90, 90, 90], r = extract(covers(file({ NetIncomeLoss: income([5, -6, 7, 9, 9, 9]), [SH]: six((i) => row(...Q[i], own[i] * M)), [PS]: six((i) => row(...Q[i], [25000, -30000, 35000, 0.1, 0.1, 0.1][i])) }, UNITS), [[FILED[3], 90], [FILED[4], 90], [FILED[5], 90]])); assert.deepEqual(r.v.sh, [null, null, null, 90, 90, 90]); assert.deepEqual(r.v.eps, [null, null, null, 0.1, 0.1, 0.1]);
});
test("an investment company's own figure stays when it is only a little off", () => {      // New Mountain Finance, 2022: the count includes shares that would come from convertible notes
  const make = (eps, profit = 74) => extract(file({ NetIncomeLoss: income([profit, 100]), GrossInvestmentIncomeOperating: income([290, 290]), NetInvestmentIncome: income([122, 122]), [SH]: [0, 1].map((i) => row(...Q[i], 114 * M)), [PS]: [row(...Q[0], eps), row(...Q[1], 0.88)] }, UNITS)).v.eps[0];
  assert.equal(make(0.74), 0.74); assert.equal(make(1.07), 0.6491, "this one is the investment income per share"); assert.equal(make(-0.06, 14800), -0.06, "a profit far beyond all income is the figure that is wrong");      // Chicago Atlantic, early 2022
});
test("counts in thousands and earnings per share in thousandths of a dollar, in the same report, are both put right", () => {      // Taboola, 2025 and 2026: 286,000 shares and 60 dollars a share
  const v = extract(file({ NetIncomeLoss: income(six(() => 30)), [SH]: six((i) => row(...Q[i], i === 3 || i === 5 ? 300 * 1e3 : 300 * M)), [PS]: six((i) => row(...Q[i], i === 3 || i === 5 ? 100 : 0.1)) }, UNITS)).v; assert.deepEqual(v.sh, [300, 300, 300, 300, 300, 300]); assert.deepEqual(v.eps, [0.1, 0.1, 0.1, 0.1, 0.1, 0.1]);
});
test("a fourth quarter of an investment company comes from its profit, whatever the year's figure per share is for", () => {      // Nuveen Churchill, 2022
  const year = (x) => row("2024-01-01", "2024-12-31", x, K), r = extract(file({ NetIncomeLoss: [...income([44, -12, 24]), year(83 * M)], GrossInvestmentIncomeOperating: [...income([90, 90, 90]), year(360 * M)], [SH]: [...[0, 1, 2].map((i) => row(...Q[i], 100 * M)), year(100 * M)], [PS]: [row(...Q[0], 0.52), row(...Q[1], -0.12), row(...Q[2], 0.24), year(0.83)] }, UNITS)); assert.equal(r.v.eps[3], 0.27);
});
test("before a merger that brought most of its shares, a company's own small count stays", () => {      // Lucid, June 2021: 3.6 million shares, 162 million on the front page of the same report
  const own = [3, 3.6, 120, null, 400, 400], eps = [-86.67, -72.22, -4.17, null, -1.25, -1.25], sent = [0, 1, 2, 4, 5], year = (x) => row("2024-01-01", "2024-12-31", x, { ...K, filed: "2025-02-25" });
  const r = extract(covers(file({ NetIncomeLoss: [...income([-260, -260, -500, null, -500, -500]), year(-1520 * M)], [SH]: [...sent.map((i) => row(...Q[i], own[i] * M)), year(71.65 * M)], [PS]: [...sent.map((i) => row(...Q[i], eps[i])), year(-21.21)] }, UNITS), [[FILED[1], 162], [FILED[2], 165], ["2025-02-25", 166], [FILED[4], 400], [FILED[5], 400]])); assert.deepEqual(r.v.sh, [3, 3.6, 120, 160, 400, 400]); assert.ok(Math.abs(r.v.eps[3] + 3.125) < 0.01, String(r.v.eps[3]));
});

// ---- gross profit that is something else ----
const grossOf = (tags) => extract(file(Object.fromEntries(Object.entries({ [REV]: six(() => 300), NetIncomeLoss: six(() => 15), ...tags }).map(([t, vals]) => [t, income(vals)])))).v.gp, LABEL = "GrossProfit", OVER = "SellingGeneralAndAdministrativeExpense", EARNED = "OperatingIncomeLoss", SPENT = "CostOfRevenue";
test("the profit of the segments under the label of gross profit is left out", () => {      // Xerox, 2025: 22 million of gross profit beside 378 million of overheads and a loss of 67 million before tax
  assert.equal(grossOf({ [LABEL]: six((i) => 5 + i), [OVER]: six(() => 80), IncomeTaxExpenseBenefit: six(() => 5) }), undefined);
  assert.equal(grossOf({ [LABEL]: six(() => 25), [EARNED]: six(() => 25) }), undefined, "operating income under that label too");      // The New York Times, 2022
});
test("where the label is wrong, sales less costs give the gross profit", () => {      // LendingTree
  assert.deepEqual(grossOf({ [LABEL]: six(() => 90), [SPENT]: six(() => 12), [OVER]: six(() => 250), [EARNED]: six(() => 20) }), six(() => 288));
  assert.deepEqual(grossOf({ [LABEL]: six((i) => (i > 2 ? 900 : null)), [SPENT]: six(() => 100) }), six(() => 200), "more than all sales cannot be right");      // Scilex, 2025
});
test("a gross profit that fits the costs stays, whatever else a company earns", () => {
  assert.deepEqual(grossOf({ [LABEL]: six(() => 50), [SPENT]: six(() => 250), [OVER]: six(() => 85), [EARNED]: six(() => 32) }), six(() => 50));      // NACCO, with its share of the profit of mines it does not own
  assert.deepEqual(grossOf({ [LABEL]: six(() => 120), [OVER]: six(() => 90), [EARNED]: six((i) => (i === 3 ? 190 : 30)) }), six(() => 120), "one large gain does not make it wrong");
});
test("sales less one part of the costs is no gross profit", () => {      // Centene, 2021
  assert.deepEqual(grossOf({ [LABEL]: six((i) => (i < 2 ? null : 24)), [SPENT]: six(() => 4) }), [null, null, 24, 24, 24, 24]);
  assert.deepEqual(grossOf({ [LABEL]: six((i) => (i < 2 ? null : 120)), [SPENT]: six(() => 160) }), [140, 140, 120, 120, 120, 120], "depreciation counted in one and not in the other is no reason to leave it out");      // Southern Copper
  assert.deepEqual(grossOf({ [LABEL]: six((i) => (i === 5 ? 24 : null)), [SPENT]: six(() => 160) }), [140, 140, 140, 140, 140, 24], "nor is a single odd figure");      // Costco
});
test("sales of what is left beside costs from before the rest was sold give no gross profit", () => {      // Vroom, 2023: sales of 44 million, costs of 188 and a gross profit of 48
  assert.deepEqual(grossOf({ [LABEL]: six((i) => (i === 4 ? 310 : 120)), [SPENT]: six((i) => (i === 4 ? 1200 : 180)) }), [120, 120, 120, 120, null, 120]);
});
test("one odd gross profit among many that fit is no wrong label", () => {      // Valvoline, 2021
  assert.deepEqual(grossOf({ [LABEL]: six((i) => (i === 2 ? 70 : 120)), [SPENT]: six(() => 180), [OVER]: six(() => 90), [EARNED]: six(() => 30) }), [120, 120, 70, 120, 120, 120]);
});

// ---- figures given under another label only ----
test("a report that gives a share count under another label only still counts", () => {      // Xerox, 2023 to 2026: with a loss there is no diluted count
  const BASIC = "WeightedAverageNumberOfSharesOutstandingBasic", year = (x) => row("2024-01-01", "2024-12-31", x * M, K), of = (basic, tags = {}) => extract(file({ NetIncomeLoss: income([-10, -10, -10, -10, -26]), [SH]: income([100, 100, 100]), [BASIC]: basic, ...tags }, { ...UNITS, [BASIC]: "shares" }));
  let r = of([...income([99, 99, 99, null, 104]), year(101)]); assert.deepEqual(r.v.sh, [100, 100, 100, 104, 104], "the fourth quarter is four times the year's 101 less the other three"); assert.equal(r.est?.sh, undefined);
  r = of([...income([30, 30, 30, null, 31]), year(30)]); assert.deepEqual(r.v.sh, [100, 100, 100, null, null], "a label that counts something else does not");
  // with a profit the plain count is too low: profit divided by earnings per share is closer
  r = extract(file({ NetIncomeLoss: income([25, 25, 25, 25, 25]), [SH]: income([100, 100, 100, 100]), [BASIC]: income([97, 97, 97, 97, 97]), [PS]: [0, 1, 2, 3, 4].map((i) => row(...Q[i], 0.25)) }, { ...UNITS, [BASIC]: "shares" })); assert.deepEqual(r.v.sh, [100, 100, 100, 100, 100]); assert.deepEqual(r.est, { sh: [4] });      // Wolverine, 2025
});
test("earnings per share under another label only are used where they fit profit and share count", () => {      // V.F., 2026
  const EPSB = "EarningsPerShareBasic", of = (ni, eps) => extract(file({ NetIncomeLoss: income([20, 20, 20, 20, ni]), [SH]: income([100, 100, 100, 100, 104]), [PS]: income([0.2, 0.2, 0.2, 0.2]).map((x) => ({ ...x, val: 0.2 })), [EPSB]: [row(...Q[4], eps)] }, { ...UNITS, [EPSB]: "USD/shares" }));
  let r = of(-26, -0.26); assert.equal(r.v.eps[4], -0.26, "as filed"); assert.equal(r.est, undefined);
  r = of(26, 0.3); assert.equal(r.v.eps[4], 0.25, "before share options it may be another figure: worked out, and marked so"); assert.deepEqual(r.est, { eps: [4] });
  const left = "IncomeLossFromContinuingOperationsPerDilutedShare", s = extract(file({ NetIncomeLoss: income([20, 20, 20, 20, 26]), [SH]: income([100, 100, 100, 100, 104]), [PS]: [0, 1, 2, 3].map((i) => row(...Q[i], 0.2)), [left]: [row(...Q[4], 0.24)] }, { ...UNITS, [left]: "USD/shares" }));
  assert.equal(s.v.eps[4], 0.25, "what the part that was kept earned is another figure"); assert.deepEqual(s.est, { eps: [4] });      // AT&T, 2021
});
test("a fourth quarter's share count is what the year's average leaves for it, if that lies between the quarters around it", () => {
  const of = (first, year, next) => extract(file({ NetIncomeLoss: income([10, 10, 10, 10, 10]), [SH]: [...income([...first, null, next]), row("2024-01-01", "2024-12-31", year * M, K)] }, UNITS)).v.sh[3];
  assert.equal(of([100, 100, 100], 110, 145), 140, "four times 110 less three times 100");      // Prologis, 2022: many new shares early in the quarter, for a company it bought
  assert.equal(of([100, 101, 102], 101.6, 104), 103.4); assert.equal(of([100, 100, 100], 98, 101), 100.5, "in a year with a loss the average leaves out share options: halfway then");
});

// ---- figures under the wrong dates ----
const inReport = (end) => ({ accn: "a" + end, filed: plus(end, 30) });      // shown again in the report for that quarter
test("a figure that a later report puts under the wrong dates is not believed", () => {      // H&R Block, 2025: the summer's loss filed a second time, as last winter's result
  const r = extract(file({ NetIncomeLoss: [...income([722.33, 100.25, -165.819]), row(...Q[0], -165.819 * M, inReport("2024-09-30"))] }));
  assert.deepEqual(r.v.ni, [722.33, 100.25, -165.819]);
});
test("a fourth quarter that only repeats the quarter after it is worked out from the year", () => {      // Mettler-Toledo, 2021
  const NEXT = 174.001 * M, r = extract(file({ NetIncomeLoss: [...income([150, 180.111, 208.003, null, 174.001]), row("2024-01-01", "2024-09-30", 538.114 * M), row("2024-01-01", "2024-12-31", 768.985 * M, K), row(...Q[4], NEXT, { accn: "b", filed: "2026-04-30" }), row(...Q[3], NEXT, inReport("2025-03-31"))] }));
  assert.deepEqual(r.v.ni, [150, 180.111, 208.003, 230.871, 174.001]);
});
test("a column of a report that stands under the wrong dates goes as a whole, with its figures per share", () => {      // Equinix, 2023
  const SALES = "RevenueFromContractWithCustomerExcludingAssessedTax", again = (x) => row(...Q[0], x, inReport("2025-03-31")), a = [0.35, 0.35, 0.36, 0.36, 0.45].map((x, i) => row(...Q[i], x));
  const r = extract(file({ [SALES]: [...income([50.111, 51.222, 52.333, 53.444, 61.234]), again(61.234 * M)], NetIncomeLoss: [...income([7.654, 7.777, 7.888, 7.999, 9.876]), again(9.876 * M)], [PS]: [...a, again(0.45)], [SH]: [...income([21.9, 22, 22, 22, 22]), again(22 * M)] }, UNITS));
  const { rev, ni, eps, sh } = at(r, "2024-03-31"); assert.deepEqual({ rev, ni, eps, sh }, { rev: 50.111, ni: 7.654, eps: 0.35, sh: 21.9 });
});
test("a figure of a few digits counts as wrongly dated where a quarterly report has no reason to show that period", () => {      // Louisiana-Pacific, 2022
  const summer = ["2023-07-01", "2023-09-30"], r = extract(file({ NetIncomeLoss: [row(...summer, 226 * M), row("2023-10-01", "2023-12-31", 33 * M), ...income([21, 44, 55, 66, 91]), row(...Q[0], 21 * M, inReport("2025-03-31")), row(...summer, 21 * M, inReport("2025-03-31"))] }));
  assert.equal(at(r, "2023-09-30").ni, 226);
});
test("a figure filed anew stays, even if another period has the same amount by chance or by nature", () => {
  let r = extract(file({ NetIncomeLoss: [...income([13, 20, 30, 40, 12]), row(...Q[0], 12 * M, inReport("2025-03-31"))] })); assert.equal(at(r, "2024-03-31").ni, 12, "12 million this year, and last year's 13 put right to 12: a report compares the two");
  r = extract(file({ NetIncomeLoss: [...income([-0.2, -0.3, -1.30001]), row(...Q[2], -1.23456 * M, inReport("2025-09-30")), row("2024-01-01", "2024-09-30", -1.23456 * M, inReport("2025-09-30"))] })); assert.equal(at(r, "2024-09-30").ni, -1.235, "a young company's nine months can be its third quarter");
});
test("a loss is never shown with a gain per share", () => {      // Iridium, 2021: 3 cents a share beside a loss of 2 million
  const COMMON = "NetIncomeLossAvailableToCommonStockholdersBasic", of = (tags = {}) => extract(file({ NetIncomeLoss: income([10, 10, 10, 10, -2.085]), [SH]: income([130, 130, 130, 130, 132.869]), [PS]: [0.08, 0.08, 0.08, 0.08, 0.03].map((x, i) => row(...Q[i], x)), ...tags }, UNITS));
  let r = of(); assert.equal(r.v.eps[4], -0.0157, "worked out from profit and share count instead"); assert.deepEqual(r.est, { eps: [4] });
  r = of({ [COMMON]: [row(...Q[4], 4 * M)] }); assert.equal(r.v.eps[4], 0.03, "unless more than that was left for ordinary shareholders, as after buying back preferred shares below their value"); assert.equal(r.est, undefined);
});
