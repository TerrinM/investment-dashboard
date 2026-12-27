// Turns one company's SEC "company facts" file into up to seven years of clean quarterly figures.
// Money is in $ millions, shares in millions, per-share figures in dollars on today's share count.
const KEEP = 28, DAY = 864e5;
const day = (d) => Date.parse(d) / DAY, iso = (n) => new Date(n * DAY).toISOString().slice(0, 10), near = (a, b) => Math.abs(day(a) - day(b)) <= 10;
const span = (r) => day(r.end) - day(r.start) + 1, isQuarter = (n) => n >= 75 && n <= 125, isYear = (n) => n >= 350 && n <= 380;
const annual = (r) => r.form.startsWith("10-K"), report = (r) => /^(10-[KQ]|8-K)/.test(r.form);
const close = (a, b, tol = 0.03) => Math.abs(a / b - 1) <= tol, off = (a, b) => Math.abs(Math.log(a / b));
const round = (v, n) => Math.round(v * n) / n, key = (r) => (r.start ?? "") + "|" + r.end;

/** One entry for every period, with all its filings, oldest first; the latest one counts.
    Rolling twelve-month totals in quarterly reports, and anything outside the financial reports, are left out. */
function periods(rows) {
  const m = new Map();
  for (const r of rows.filter(report).sort((a, b) => (a.filed < b.filed ? -1 : a.filed > b.filed ? 1 : 0))) {
    if (r.start && r.form.startsWith("10-Q") && isYear(span(r))) continue;
    const p = m.get(key(r)); if (p) { p.all.push(r); p.val = r.val; p.filed = r.filed; } else m.set(key(r), { start: r.start, end: r.end, val: r.val, filed: r.filed, all: [r] });
  }
  return [...m.values()];
}
/** When a period first had the figure it has now. */
const since = (p) => { let i = p.all.length - 1; while (i > 0 && p.all[i - 1].val === p.val) i--; return day(p.all[i].filed); };
/** What is left of a longer total after the shorter ones inside it, all as they stood at the same time: a year is never mixed with nine months that were restated before or after it. */
function rest(p, parts) {
  const from = Math.max(...parts.map(since)), later = p.all.filter((r) => day(r.filed) >= from), total = (vals) => vals.reduce((a, b) => a + b, 0);
  if (later.length) return (later.filter((r) => day(r.filed) < from + 300).at(-1) ?? later[0]).val - total(parts.map((x) => x.val));
  const last = p.all.at(-1), then = (x) => (x.all.filter((r) => r.filed <= last.filed).at(-1) ?? x.all[0]).val; return last.val - total(parts.map(then));
}
/** Filed values by footing (see newFootings): the last one on each. */
const byEra = (p, era) => new Map(p.all.map((r) => [era(r.filed), r.val]));
/** The footings on which a line's own figures were filed again more than 3% different. */
function restatedOn(ps, era) {
  const on = new Set(); for (const p of ps) { const m = [...byEra(p, era)]; for (let i = 1; i < m.length; i++) if (m[i][1] !== m[i - 1][1] && !close(m[i][1], m[i - 1][1])) for (let k = m[i - 1][0] + 1; k <= m[i][0]; k++) on.add(k); }
  return on;
}
/** A figure worked out from others, on every footing on which all of them were filed. Without one they may not belong together: the figure is a guess, or unknown (NaN) if the line was restated in between. */
function worked(p, parts, era, moved) {
  const has = [p, ...parts].map((x) => new Set(x.all.map((r) => era(r.filed)))), shared = [...has[0]].filter((k) => has.every((h) => h.has(k))).sort((a, b) => a - b);
  const only = (x, k) => { const all = x.all.filter((r) => era(r.filed) === k); return { all, val: all.at(-1).val }; }, eras = new Map(shared.map((k) => [k, rest(only(p, k), parts.map((x) => only(x, k)))]));
  const k = shared.at(-1), tops = has.map((h) => Math.max(...h)), broken = k == null && [...moved].some((m) => m > Math.min(...tops) && m <= Math.max(...tops)); return { val: broken ? NaN : k == null ? rest(p, parts) : eras.get(k), filed: k == null ? p.filed : only(p, k).all.at(-1).filed, eras };
}

/** Quarter figures by end date, each with its filing date: as reported, else one running total minus the one before, else the year minus three quarters. */
function quarters(ps, era) {
  const all = ps.filter((p) => p.start && span(p) >= 75 && span(p) <= 380), out = new Map(), by = new Map(), direct = all.filter((p) => isQuarter(span(p))).sort((a, b) => (a.filed < b.filed ? -1 : 1)), at = era ?? (() => 0), moved = era ? restatedOn(all, era) : [];
  for (const p of direct) out.set(p.end, { val: p.val, filed: p.filed, eras: byEra(p, at) });
  for (const p of all) (by.get(p.start) ?? by.set(p.start, []).get(p.start)).push(p);
  for (const p of all.filter((x) => span(x) > 125).sort((a, b) => span(a) - span(b))) {
    const have = out.get(p.end); if (have && !era) continue;
    const before = by.get(p.start).find((x) => isQuarter(day(p.end) - day(x.end))), three = before || !isYear(span(p)) ? [] : direct.filter((x) => day(x.start) >= day(p.start) - 5 && day(x.end) < day(p.end) - 60), parts = before ? [before] : three;
    if (!before && parts.length !== 3) continue;
    const x = worked(p, parts, at, moved); if (!have) out.set(p.end, x); else for (const [k, val] of x.eras) if (!have.eras.has(k)) have.eras.set(k, val);
  }
  return out;
}
const yearly = (ps) => new Map(ps.filter((p) => p.start && isYear(span(p))).map((p) => [p.end, p]));
/** The figure for a date, allowing for filers that move a quarter end by a few days. */
function on(map, end) {
  if (map.has(end)) return map.get(end);
  for (const [e, v] of map) if (near(e, end)) return v;
  return null;
}
/** A reader for one kind of period. get(labels) takes the first label that has a figure. get.total(labels) picks the label that carries the total: the one
    used for the same period a year later, because that filing puts the two side by side; otherwise the largest. later(i) is the place of that period in the list. */
function reader(list, find, later) {
  const get = (...tags) => list.map((e) => { for (const t of tags) { const x = find(t, e); if (x) return x.val; } return null; });
  get.total = (...tags) => { const out = list.map(() => null), used = list.map(() => null);
    for (const i of list.map((_, k) => k).sort((a, b) => later(b, true) - later(a, true))) {
      const c = tags.map((t, n) => { const x = [t].flat().map((u) => find(u, list[i])); return x.every(Boolean) ? { n, val: x.reduce((a, y) => a + y.val, 0), filed: day(x[0].filed) } : null; }).filter((x) => x && !Number.isNaN(x.val)); if (!c.length) continue;
      const same = c.filter((x) => used[later(i)]?.has(x.n)), last = Math.max(...same.map((x) => x.filed)), pool = same.length ? same.filter((x) => last - x.filed < 60) : c;
      out[i] = Math.max(...pool.map((x) => x.val)); used[i] = new Set(c.filter((x) => Math.abs(x.val - out[i]) <= 0.001 * Math.abs(out[i])).map((x) => x.n)); }
    return out; };
  return get;
}

// ---- stock splits: found where a period was filed again on a new share count ----
const ratio = (x) => { for (const [r, f] of [[x, (n) => n], [1 / x, (n) => 1 / n]]) { const n = r < 1.6 ? 1.5 : Math.round(r); if (r > 1.4 && r < 200 && Math.abs(r / n - 1) < 0.006) return f(n); } return null; };
/** shareRows and epsRows are filed figures; covers are the share counts on the front page of each report, which are always up to date. */
function splitEvents(shareRows, epsRows, covers) {
  const found = [], scan = (rows, size, tol) => { const by = new Map(); for (const r of rows) (by.get(key(r)) ?? by.set(key(r), []).get(key(r))).push(r);
    for (const list of by.values()) { list.sort((a, b) => (a.filed < b.filed ? -1 : 1)); for (let i = 1; i < list.length; i++) { const a = list[i - 1], b = list[i]; if (a.filed === b.filed || !(a.val * b.val > 0)) continue; const x = size(a.val, b.val), f = tol ? [2, 3, 4, 5, 10, 20].flatMap((n) => [n, 1 / n]).find((n) => Math.abs(x / n - 1) < tol) : ratio(x); if (f) found.push({ f, lo: a.filed, hi: b.filed }); } } };
  scan(shareRows, (a, b) => b / a);
  if (!found.length) { scan(epsRows.filter((r) => Math.abs(r.val) >= 0.25), (a, b) => a / b, 0.04); if (found.length < 2) found.length = 0; }   // one restated figure can look like a split; two or more do not
  const ev = [];
  for (const x of found.sort((a, b) => (a.hi < b.hi ? -1 : 1))) {
    const same = ev.find((y) => Math.abs(y.f / x.f - 1) < 0.01 && x.lo < y.hi && y.lo < x.hi);
    if (same) { if (x.lo > same.lo) same.lo = x.lo; if (x.hi < same.hi) same.hi = x.hi; } else ev.push({ ...x });
  }
  const front = [...covers].sort((a, b) => (a.filed < b.filed ? -1 : 1));   // the cover count jumps in the first report after the split
  for (const x of ev) for (let i = 1; i < front.length; i++) { const a = front[i - 1], b = front[i]; if (a.filed >= x.lo && b.filed <= x.hi && Math.abs(b.val / a.val / x.f - 1) < 0.08) { x.lo = a.filed; x.hi = b.filed; break; } }
  // a figure filed again only after two splits shows both at once; keep the separate ones
  return ev.filter((x) => { const inside = ev.filter((y) => y !== x && y.lo >= x.lo && y.hi <= x.hi); return inside.length < 2 || Math.abs(inside.reduce((p, y) => p * y.f, 1) / x.f - 1) > 0.02; });
}

// ---- the labels companies file each figure under ----
const REVENUE = ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueNet", "RegulatedAndUnregulatedOperatingRevenue", "RealEstateRevenueNet", "SalesRevenueGoodsNet", "GrossInvestmentIncomeOperating"];
const OCF = "NetCashProvidedByUsedInOperatingActivities", ANCHORS = ["NetIncomeLoss", "ProfitLoss", ...REVENUE, OCF];
const PRETAX = ["IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest", "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments"];
const NET_CAPEX = "PaymentsForProceedsFromProductiveAssets", CAPEX = ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets", "PaymentsForCapitalImprovements", "PaymentsToAcquireOtherPropertyPlantAndEquipment", "PaymentsToAcquireMachineryAndEquipment", "PaymentsToExploreAndDevelopOilAndGasProperties", "PaymentsToAcquireOilAndGasPropertyAndEquipment", "PaymentsToAcquireOtherProductiveAssets", NET_CAPEX];
const SOFTWARE = ["PaymentsToDevelopSoftware", "PaymentsForSoftware", "PaymentsToAcquireSoftware"];
const BUYBACKS = ["PaymentsForRepurchaseOfCommonStock", "PaymentsForRepurchaseOfEquity", "StockRepurchasedAndRetiredDuringPeriodValue", "StockRepurchasedDuringPeriodValue", "TreasuryStockValueAcquiredCostMethod"];
const DIVIDENDS = ["PaymentsOfDividendsCommonStock", "PaymentsOfDividends", "PaymentsOfOrdinaryDividends", "PaymentsOfCapitalDistribution", "DistributionMadeToLimitedPartnerCashDistributionsPaid", "DividendsCommonStockCash", "DividendsCommonStock"];
const DILUTED = ["WeightedAverageNumberOfDilutedSharesOutstanding", "WeightedAverageNumberOfShareOutstandingBasicAndDiluted", "WeightedAverageLimitedPartnershipUnitsOutstandingDiluted", "WeightedAverageNumberOfSharesOutstandingBasic", "WeightedAverageLimitedPartnershipUnitsOutstanding"];
const EPS = ["EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted", "NetIncomeLossNetOfTaxPerOutstandingLimitedPartnershipUnitDiluted", "EarningsPerShareBasic", "NetIncomeLossPerOutstandingLimitedPartnershipUnitBasicNetOfTax", "IncomeLossFromContinuingOperationsPerDilutedShare"];
const ONE_KIND = ["SeniorNotes", "SeniorLongTermNotes", "SecuredDebt", "SecuredLongTermDebt", "UnsecuredDebt", "UnsecuredLongTermDebt", "SubordinatedDebt", "SubordinatedLongTermDebt", "JuniorSubordinatedNotes", "LineOfCredit", "LongTermLineOfCredit", "LoansPayable", "LongTermLoansPayable", "LongTermNotesPayable", "ConvertibleDebt", "ConvertibleDebtNoncurrent", "ConvertibleNotesPayable", "ConvertibleLongTermNotesPayable", "OtherLongTermDebt", "OtherLongTermDebtNoncurrent", "OtherBorrowings", "NotesPayable", "CommercialPaper"];
const OWED = /Debt|Borrowing|Notes(AndLoans)?Payable|SeniorNotes|LineOfCredit|LoansPayable|CommercialPaper|AdvancesFromFederalHomeLoan/, NOT_OWED = /Securities|HeldToMaturity|Maturit|Unamortized|FairValue|Capacity|Percent|Rate|Discount|Premium|Cost|Receivable|Allowance|Collateral|Pledged|Loss|Availab|Interest|Tax|Term$|FaceAmount|Commitment|Unused|MaximumAmount/;

const SIGNED = new Set(["ni", "oi", "pti", "tax", "ocf", "gp"]);   // figures that can be losses
const or = (a, b) => a.map((v, i) => (Number.isNaN(v) ? b[i] : null) ?? v ?? b[i]), plus = (a, b) => a.map((v, i) => (v == null || b[i] == null ? null : v + b[i])), add0 = (a, b) => a.map((x, i) => (x == null && b[i] == null ? null : (x ?? 0) + (b[i] ?? 0)));
/** Money that flows through a period. The same sums work for quarters and for whole years. */
function flows(get, orNone) {
  const v = {}, dep = get("Depreciation"), amort = get("AmortizationOfIntangibleAssets"), splitUp = amort.some((x) => x != null);
  v.rev = or(or(get("RevenuesNetOfInterestExpense"), get.total(...REVENUE, ["InterestIncomeExpenseNet", "NoninterestIncome"])), get("InterestAndDividendIncomeOperating"));
  v.cost = get("CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold");
  v.gp = or(get("GrossProfit"), v.rev.map((r, i) => (r == null || !(v.cost[i] > 0) ? null : r - v.cost[i])));
  v.rd = get("ResearchAndDevelopmentExpense", "ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost", "ResearchAndDevelopmentExpenseSoftwareExcludingAcquiredInProcessCost");
  v.sga = or(get("SellingGeneralAndAdministrativeExpense"), plus(get("SellingAndMarketingExpense"), get("GeneralAndAdministrativeExpense")));
  v.oi = get("OperatingIncomeLoss"); v.pti = get(...PRETAX); v.tax = get("IncomeTaxExpenseBenefit");
  v.ni = get("NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic");
  v.ocf = get(OCF, OCF + "ContinuingOperations"); v.cx = get(...CAPEX);
  v.da = or(get("DepreciationDepletionAndAmortization", "DepreciationAmortizationAndAccretionNet", "DepreciationAndAmortization"), dep.map((x, i) => (x == null ? null : amort[i] != null ? x + amort[i] : splitUp ? null : x)));
  v.sbc = get("ShareBasedCompensation", "AllocatedShareBasedCompensationExpense");
  v.bb = orNone(BUYBACKS); v.dv = orNone(DIVIDENDS);
  return v;
}

const TOTAL = { 1060391: "RevenueFromContractWithCustomerExcludingAssessedTax" };      // Republic Services: "Revenues" counts what its divisions sell each other
const PROFITS = ["OperatingIncomeLoss", ...PRETAX], SPENT = ["CostsAndExpenses", "OperatingExpenses", "BenefitsLossesAndExpenses", "OperatingCostsAndExpenses"], COST = ["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold"];
/** Which label has the total revenue, where a report gives different figures under several: the one that equals costs plus profit. `inReport` has it for each report that settles it; `best` is
    for the others: the label that has it nearly everywhere else, or, where costs and profit never tell, "Revenues", unless it is far smaller. Only the last seven years count. */
function totalLabels(flow, beside, id) {
  const at = (t) => new Map(flow(t).filter((r) => span(r) >= 75).map((r) => [id(r), r.val])), sets = [PROFITS, SPENT, COST].map((l) => l.map(at)), gross = at("GrossProfit"), won = {}, lost = {}, seen = {}, reports = new Map(), more = (o, t) => { o[t] = (o[t] ?? 0) + 1; };
  const from = Math.max(...[...beside.values()].map(([[, , r]]) => day(r.end))) - 2650; let fair = 0;
  for (const [k, list] of beside) {
    const [[, , { accn, end }]] = list, vals = list.map(([, x]) => x), top = Math.max(...vals); if (day(end) < from || vals.length < 2 || !(top > 0) || close(Math.min(...vals), top, 0.005)) continue;
    const [profit, spent, cost] = sets.map((l) => l.map((m) => m.get(k))), have = (l) => l.filter((x) => x != null), g = gross.get(k), sums = [...have(cost).filter(() => g != null).map((x) => x + g), ...have(profit).flatMap((p) => [...have(spent).map((x) => p + x), ...(spent[1] == null ? [] : have(cost).map((x) => p + spent[1] + x))])];
    const right = new Set(list.filter(([, x]) => sums.some((y) => close(y, x, 0.002))).map(([t]) => t)), here = reports.get(accn) ?? reports.set(accn, {}).get(accn); if (list.find(([t]) => t === REVENUE[0])?.[1] >= 0.5 * top) fair++;
    for (const t of new Set(list.map(([t]) => t))) { more(seen, t); if (right.has(t)) { more(won, t); more(here, t); } else if (right.size) more(lost, t); }
  }
  const inReport = new Map(); for (const [accn, here] of reports) { const [t, ...others] = Object.keys(here); if (t && !others.length && here[t] >= 2) inReport.set(accn, t); }
  const top = REVENUE.filter((t) => won[t]).sort((a, b) => won[b] - won[a])[0], best = top ? (won[top] >= 3 && won[top] >= 3 * (lost[top] ?? 0) ? top : null) : seen[REVENUE[0]] >= 8 && fair >= 0.9 * seen[REVENUE[0]] ? REVENUE[0] : null;
  return { best, inReport };
}

/** Mistakes in the filings that can be told from the figures themselves. */
function repaired(F, cik) {
  const out = { ...F }, usd = (t) => out[t]?.units?.USD ?? [], set = (t, rows) => { out[t] = { ...out[t], units: { ...out[t].units, USD: rows } }; }, flow = (t) => usd(t).filter((r) => r.start), id = (r) => r.accn + key(r);
  if (usd(NET_CAPEX).some((r) => r.end > "2019" && r.val < 0)) delete out[NET_CAPEX];
  for (const t of CAPEX) if (flow(t).some((r) => r.val < 0)) set(t, usd(t).filter((r) => !(r.val < 0)));
  // software listed apart from other capital spending in annual reports only: quarterly reports have one figure for both, which can then be more than the year's
  const apart = new Map(); for (const t of SOFTWARE) for (const r of flow(t)) apart.set(id(r), (apart.get(id(r)) ?? 0) + r.val);
  const whole = (r) => annual(r) && isYear(span(r)) && apart.has(id(r)), ppe = flow(CAPEX[0]); if (ppe.some((r) => whole(r) && ppe.some((x) => near(x.start, r.start) && span(x) > 250 && span(x) < 295 && !apart.has(id(x)) && x.val > r.val && x.val <= r.val + apart.get(id(r))))) set(CAPEX[0], usd(CAPEX[0]).map((r) => (r.start && whole(r) ? { ...r, val: r.val + apart.get(id(r)) } : r)));
  // a whole year filed under the dates of its fourth quarter: every figure in that report with those dates is the year's
  for (const t of REVENUE) for (const r of flow(t).filter((r) => annual(r) && isQuarter(span(r)))) {
    const nine = usd(t).find((x) => x.start && span(x) > 250 && span(x) < 295 && Math.abs(day(r.end) - day(x.end) - 91) < 14); if (!nine || !(nine.val > 0) || usd(t).some((x) => x.accn === r.accn && x.start && isYear(span(x)) && x.end === r.end && !close(x.val, r.val, 0.005))) continue;
    const q = (r.val - nine.val) / (nine.val / 3); if (q < 0.5 || q > 1.7) continue;
    for (const u of Object.keys(out)) if (usd(u).some((x) => x.accn === r.accn && x.start === r.start && x.end === r.end)) set(u, usd(u).map((x) => (x.accn === r.accn && x.start === r.start && x.end === r.end ? { ...x, start: nine.start } : x)));
  }
  // a year's figure filed again under the dates of a quarter
  for (const t of Object.keys(out)) { const odd = flow(t).filter((r) => r.val && annual(r) && isQuarter(span(r))); if (!odd.length) continue;
    const years = new Set(flow(t).filter((r) => isYear(span(r))).map((r) => r.val)), bad = new Set(odd.filter((r) => years.has(r.val))); if (bad.size) set(t, usd(t).filter((r) => !bad.has(r))); }
  // several revenue labels with different figures: only the one that has the total stays
  const besides = () => { const m = new Map(); for (const t of REVENUE) for (const r of flow(t)) (m.get(id(r)) ?? m.set(id(r), []).get(id(r))).push([t, r.val, r]); return m; };
  const only = (pick) => { const m = new Map(REVENUE.flatMap((t) => flow(t).filter((r) => pick(r) === t).map((r) => [id(r), [t, r.val]]))); for (const t of REVENUE) if (usd(t).length) set(t, usd(t).filter((r) => { const x = r.start && m.get(id(r)); return !x || x[0] === t || close(r.val, x[1], 0.001); })); };
  const { best, inReport } = TOTAL[cik] ? { best: TOTAL[cik] } : totalLabels(flow, besides(), id); if (inReport) only((r) => inReport.get(r.accn));
  // a label that covers a part of sales in some reports and all of them in others: never more than another label in the same report, and once filed again at what that one had said. There the other one has the total
  const beside = besides(), kept = {};
  for (const t of REVENUE) { const own = new Map(), other = (r) => beside.get(id(r)).filter(([u, x]) => u !== t && r.val > 0 && !close(x, r.val, 0.005)); for (const r of flow(t)) (own.get(key(r)) ?? own.set(key(r), []).get(key(r))).push(r);
    const apart = flow(t).flatMap((r) => other(r).map(([u, x]) => ({ u, r, x }))), wider = new Set(apart.filter(({ r, x }) => own.get(key(r)).some((o) => o.accn !== r.accn && close(o.val, x, 0.001))).map(({ u }) => u)); for (const { u, r, x } of apart) if (x < r.val) wider.delete(u); if (wider.size) kept[t] = usd(t).map((r) => { const total = r.start && other(r).find(([u]) => wider.has(u)); return total ? { ...r, val: total[1] } : r; }); }
  for (const t of Object.keys(kept)) set(t, kept[t]);
  if (best) only((r) => (inReport?.has(r.accn) ? null : best));
  return out;
}

/** What the quarters before a running total come to now: the total less the quarter in the same report. Kept only where that is news, as after the sale of a division. */
function implied(ps, news) {
  for (const y of ps.filter((p) => p.start && span(p) > 125 && span(p) < 300)) {
    const q = ps.find((x) => x.start && x.end === y.end && isQuarter(span(x))), p = q && ps.find((x) => x.start === y.start && isQuarter(day(y.end) - day(x.end))); if (!p) continue;
    const more = y.all.flatMap((r) => { const own = q.all.find((x) => x.accn === r.accn), was = p.all.filter((x) => x.filed < r.filed).at(-1), x = own && { ...r, end: p.end, val: r.val - own.val }; return x && was && !p.all.some((o) => o.accn === r.accn) && news(was, x) ? [x] : []; });
    if (more.length) { p.all = [...p.all, ...more].sort((a, b) => (a.filed < b.filed ? -1 : a.filed > b.filed ? 1 : 0)); p.val = p.all.at(-1).val; p.filed = p.all.at(-1).filed; }
  }
  return ps;
}

/** The dates on which a company began to report on a new footing. Selling or splitting off a division changes its past figures too, but they are filed again only bit by bit: each report
    restates just the periods it compares itself with. These are the fewest dates that explain every restatement of more than 3%, each the first report after the last one known to be on the
    old footing. A total that carries on under another label was not restated. */
function newFootings(lists, all) {
  const told = new Map(), moved = [], steady = [], dates = [], filed = [...new Set(lists.flat().flatMap((p) => p.all.map((r) => day(r.filed))))].sort((a, b) => a - b);
  for (const p of all.flat()) for (const r of p.all) { const id = r.accn + key(p); (told.get(id) ?? told.set(id, []).get(id)).push(r.val); }
  for (const p of lists.flat()) p.all.forEach((b, i) => { const a = p.all[i - 1]; if (!a || !(b.filed > a.filed) || !(a.val > 0) || !(b.val > 0)) return; const between = [day(a.filed), day(b.filed)];
    if (close(a.val, b.val, 0.005)) steady.push(between); else if (!close(a.val, b.val) && !told.get(b.accn + key(p))?.some((x) => close(x, a.val, 0.005))) moved.push(between); });
  for (const [lo, hi] of moved.sort((a, b) => a[1] - b[1])) { if (dates.at(-1) > lo) continue;
    const from = Math.max(...moved.filter((m) => m[0] < hi && m[1] >= hi).map((m) => m[0])), old = Math.max(from, ...steady.filter((m) => m[0] <= from && m[1] < hi).map((m) => m[1])); dates.push(filed.find((d) => d > old)); }
  return dates;
}

/** The record, with every quarter on the footing of the quarters around it. `like` and `ly` hold, for the quarters and fiscal years where revenue stands on another footing than a year
    earlier, the two figures that can be compared for growth; 0 where there are none. */
export function extract(file, info = {}) {
  const F = repaired(file.facts["us-gaap"] ?? {}, +file.cik), facts = { ...file, facts: { ...file.facts, "us-gaap": F } }, one = read(facts, info); if (!one) return null;
  const { labels, running, ...first } = one; if (!labels.length) return first;
  const list = (t) => periods(F[t]?.units?.USD ?? []).filter((p) => p.start && span(p) >= 75 && span(p) <= 380), lists = labels.map(list), dates = newFootings(labels.map((t) => implied(list(t), (a, b) => a.val > 0 && b.val > 0 && !close(a.val, b.val))), REVENUE.map(list)), era = (filed) => { let k = 0; while (dates[k] <= day(filed)) k++; return k; };
  const told = labels.map((t) => quarters(implied(list(t), (a, b) => era(b.filed) > era(a.filed)), era)), same = (x, shown) => x > 0 && close(x / 1e6, shown, 0.001); let r = first;
  const stands = (rec, i) => new Set(told.flatMap((q) => [...(on(q, rec.e[i])?.eras ?? [])].filter(([, x]) => same(x, rec.v.rev?.[i])).map(([k]) => k)));      // the footings a quarter's figure stands on
  if (dates.length) {
    const plain = lists.map((ps) => quarters(ps)), mine = r.e.map((e, i) => { const n = plain.findIndex((q) => same(on(q, e)?.val, r.v.rev?.[i])); return n < 0 ? null : on(told[n], e); }), drop = [], blank = []; let low = Infinity, ref;
    for (let i = mine.length - 1; i >= 0; i--) { const x = mine[i]; if (!x) continue; if (!x.eras.size) { blank.push(i); continue; }
      const now = Math.max(...x.eras.keys()), b = x.eras.get(now); if (now <= low) { low = now; ref = b; continue; }      // on a newer footing than a quarter after it: back to where that one stands
      const was = Math.max(...[...x.eras.keys()].filter((k) => k <= low)), a = x.eras.get(was); if (a > 0 && !close(a, b) && (was === low || off(a, ref) < off(b, ref))) drop.push({ end: r.e[i], from: dates[low] }); }
    const again = () => { ({ labels: r.labels, running: r.running, ...r } = read(facts, info, { era, drop, blank })); }; again();
    const mixed = (r.est?.rev ?? []).filter((i) => { const totals = lists.flat().map((p) => { const n = Math.round(span(p) / 91.3), z = r.e.findIndex((e) => near(e, p.end)); return { p, n, own: z - n < -1 || z < i || z - n >= i ? null : r.e.map((_, j) => j).slice(z - n + 1, z + 1) }; }).filter(({ p, n, own }) => own && n > 1 && close(p.val / 1e6, own.reduce((t, j) => t + r.v.rev[j], 0), 0.001));
      const kept = (own) => own.filter((j) => !r.est.rev.includes(j)); return totals.length && !totals.some(({ p, own }) => p.all.some((x) => x.val === p.val && kept(own).every((j) => stands(r, j).has(era(x.filed))))); });
    if (mixed.length) { blank.push(...mixed); again(); }      // estimated from a year on one footing and quarters on another
  }
  const name = (i, n) => (n === 4 ? (r.f0 + i - 3) / 4 : `${(r.f0 + i - n + 1) / 4}.${n}`), added = (k, i, n) => { const q = (r.v[k] ?? []).slice(Math.max(0, i - n + 1), i + 1); return q.length === n && q.every((x) => x != null) ? q.reduce((a, b) => a + b, 0) : null; };
  for (const [k, end, n, x] of running) { const i = r.e.indexOf(end), t = i < 0 ? x : added(k, i, n); if (t == null || Math.abs(t - x) > Math.max(0.005 * Math.abs(x), 0.0021)) (r.y[k] ??= {})[name(i, n)] = x; }
  const pick = (found, A, B) => { if (!found.length || found.some((f) => close(A / B, f.a / f.b, 0.015))) return null; const far = (f) => Math.min(off(f.a / 1e6, A), off(f.b / 1e6, B)); const f = found.sort((x, y) => (Math.abs(far(x) - far(y)) > 0.002 ? far(x) - far(y) : y.k - x.k))[0]; return [f.a, f.b].map((x) => round(x / 1e6, 1000)); };
  const like = {}, ly = {}, rev = r.v.rev ?? [], whole = (i, n) => r.y.rev?.[name(i, n)] ?? added("rev", i, n);
  rev.forEach((A, i) => { const B = rev[i - 4]; if (!(A > 0) || !(B > 0)) return; const found = [], now = new Set(), then = new Set();
    for (const q of told) { const x = on(q, r.e[i])?.eras ?? new Map(), y = on(q, r.e[i - 4])?.eras ?? new Map(); for (const [k, b] of y) if (same(b, B)) then.add(k); for (const [k, a] of x) { if (same(a, A)) now.add(k); if (a > 0 && y.get(k) > 0) found.push({ k, a, b: y.get(k) }); } }
    const pair = pick(found, A, B); if (pair) like[i] = pair; else if (!found.length && now.size && then.size && ![...now].some((k) => then.has(k))) like[i] = 0; });
  r.e.forEach((e, i) => { const n = ((r.f0 + i) % 4) + 1; if (n < 2 || i < n + 3) return; const A = whole(i, n), B = whole(i - 4, n); if (!(A > 0) || !(B > 0)) return;      // two or three quarters are the year to date
    const found = lists.flatMap((ps) => { const [x, y] = [i, i - 4].map((j) => ps.find((p) => Math.round(span(p) / 91.3) === n && near(p.end, r.e[j]) && (j < n || Math.abs(day(p.start) - day(r.e[j - n]) - 1) <= 10))); return x && y ? x.all.flatMap((a) => y.all.filter((b) => b.accn === a.accn && a.val > 0 && b.val > 0).map((b) => ({ k: day(a.filed), a: a.val, b: b.val }))) : []; }), pair = pick(found, A, B); if (pair) ly[name(i, n)] = pair; });
  return { ...r, ...(Object.keys(like).length && { like }), ...(Object.keys(ly).length && { ly }) };
}

const CONTINUING = ["rev", "cost", "gp", "rd", "sga", "oi", "pti", "tax"];      // lines that leave out what was sold
function read(file, info, { era, drop = [], blank = [] } = {}) {
  const F = file.facts["us-gaap"] ?? {}, dei = file.facts.dei ?? {}, kept = (r) => !r.start || span(r) > 300 || !drop.some((d) => day(r.filed) >= d.from && near(r.end, d.end)), rows = (tag, unit = "USD") => { const all = F[tag]?.units?.[unit] ?? []; return drop.length && unit === "USD" ? all.filter(kept) : all; };
  const once = (f) => { const m = new Map(); return (t) => m.get(t) ?? m.set(t, f(t)).get(t); }, P = once((t) => (era ? implied(periods(rows(t)), (a, b) => era(b.filed) > era(a.filed)) : periods(rows(t)))), Q = once((t) => quarters(P(t), era)), Y = once((t) => yearly(P(t)));

  // the company's own quarters, newest last, with a slot left empty where one was never reported
  const sums = new Map([...ANCHORS, ...CAPEX].flatMap((t) => P(t)).filter((p) => p.start && span(p) > 125 && span(p) <= 380).map((p) => [key(p), p]));   // half years, nine months, years
  const known = [...new Set([...ANCHORS.flatMap((t) => [...Q(t).keys()]), ...[...sums.values()].map((p) => p.end)])].sort(), ends = known.filter((e, i) => i === known.length - 1 || day(known[i + 1]) - day(e) > 10);
  if (!ends.length) return null;
  const chain = [ends.at(-1)], real = [true];
  for (let i = ends.length - 2; i >= 0 && chain.length < KEEP; i--) {
    const gap = day(chain[0]) - day(ends[i]); if (gap < 75) continue;
    const miss = gap <= 125 ? 0 : Math.max(1, Math.round(gap / 91.3) - 1), from = day(chain[0]);
    for (let k = 1; k <= miss && chain.length < KEEP; k++) { chain.unshift(iso(Math.round(from - (gap * k) / (miss + 1)))); real.unshift(false); }
    if (chain.length < KEEP) { chain.unshift(ends[i]); real.unshift(true); }
  }
  const first = [...sums.values()].find((p) => isYear(span(p)) && near(p.end, chain[0])), start = day(chain[0]);   // room for the quarters of a year that was only filed whole
  if (first) for (let k = 1; k <= 3 && chain.length < KEEP; k++) { chain.unshift(iso(Math.round(start - 91.3 * k))); real.unshift(false); }
  const N = chain.length, arr = (f) => chain.map((e, i) => f(e, i)), where = (end) => chain.findIndex((e) => near(e, end));

  // closest calendar quarters, one each
  const calEnd = (s) => Date.UTC(Math.floor(s / 4), (s % 4) * 3 + 3, 0) / DAY, y0 = +chain[0].slice(0, 4) * 4;
  const off = (s) => chain.reduce((t, e, i) => t + (real[i] ? Math.abs(day(e) - calEnd(s + i)) : 0), 0);
  let s0 = y0 - 2; for (let s = y0 - 1; s <= y0 + 5; s++) if (off(s) < off(s0)) s0 = s;

  // fiscal years, named the way the company names them
  const byReport = new Map(), votes = {}, yearOf = (e) => +iso(day(e) - 10).slice(0, 4);
  for (const t of ANCHORS) for (const r of rows(t)) if (r.start && annual(r) && isYear(span(r))) { const b = byReport.get(r.accn); if (!b || r.end > b.end) byReport.set(r.accn, r); }
  for (const r of byReport.values()) if (r.fy) { const v = yearOf(r.end) - r.fy; votes[v] = (votes[v] ?? 0) + 1; }
  const lag = +(Object.entries(votes).filter(([v]) => v === "0" || v === "1").sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0), nameOf = (e) => yearOf(e) - lag;
  const yearEnds = [...new Set(ANCHORS.flatMap((t) => [...Y(t).keys()]))].sort(), iY = yearEnds.length ? where(yearEnds.at(-1)) : -1, f0 = iY >= 0 ? nameOf(yearEnds.at(-1)) * 4 + 3 - iY : s0;

  // ---- money that flows through a quarter ----
  // buybacks and dividends: nothing filed for a period that has a cash flow statement means none were made
  const withZeros = (tags) => { const seen = new Set(), out = []; for (const t of tags) { const r = rows(t).filter((x) => !seen.has(key(x))); r.forEach((x) => seen.add(key(x))); out.push(...r); } return periods([...out, ...rows(OCF).filter((x) => !seen.has(key(x))).map((x) => ({ ...x, val: 0 }))]); };
  const v = flows(reader(chain, (t, e) => on(Q(t), e), (i, order) => (order ? i : i + 4)), (tags) => { const q = quarters(withZeros(tags), era); return arr((e) => on(q, e)?.val ?? null); });
  const whole = [...new Set(chain.map((e, i) => (yearEnds.find((y) => near(y, e)) && i >= 3 ? e : null)).filter(Boolean))], byYear = flows(reader(whole, (t, e) => on(Y(t), e), (i, order) => (order ? i : i + 1)), (tags) => { const y = yearly(withZeros(tags)); return whole.map((e) => on(y, e)?.val ?? null); });
  // totals for several quarters fill the ones missing inside them: exactly if one is missing, shared out evenly and marked as an estimate if several are
  const est = {}, totals = [...sums.values()].sort((a, b) => span(a) - span(b)), T = once((t) => new Map(P(t).map((p) => [key(p), p])));
  const byTotal = flows(reader(totals, (t, p) => T(t).get(key(p)), (i, order) => (order ? day(totals[i].end) : totals.findIndex((p) => Math.abs(day(p.start) - day(totals[i].start) - 365) < 9 && Math.abs(day(p.end) - day(totals[i].end) - 365) < 9))), (tags) => { const m = new Map(withZeros(tags).map((p) => [key(p), p.val])); return totals.map((p) => m.get(key(p)) ?? null); });
  // a quarter with nearly the whole year's revenue, or less than none in a year that had some, is usually a mislabelled filing: work it out again from the year
  whole.forEach((e, j) => { const x = byYear.rev[j], i = where(e), nine = totals.findIndex((p) => near(p.end, chain[i - 1]) && Math.round(span(p) / 91.3) === 3); if (!(x > 0)) return;
    for (let k = i - 3; k <= i; k++) if (v.rev[k] > 0.8 * x || v.rev[k] < 0) { const others = [i - 3, i - 2, i - 1, i].filter((q) => q !== k).map((q) => v.rev[q]), sum = k === i && byTotal.rev[nine] != null ? byTotal.rev[nine] : others.every((o) => o != null) ? others[0] + others[1] + others[2] : null;
      if (sum != null && x - sum > 0 && x - sum < 0.8 * x) v.rev[k] = x - sum; } });
  totals.forEach((p, j) => { const b = where(p.end), n = Math.round(span(p) / 91.3), a = b - n + 1; if (b < 0 || a < 0) return;
    for (const k of Object.keys(v)) { const x = byTotal[k][j], idx = Array.from({ length: n }, (_, d) => a + d), empty = idx.filter((i) => v[k][i] == null); if (x == null || !empty.length || (n === 4 && empty.length === 4)) continue;
      const rest = x - idx.reduce((t, i) => t + (v[k][i] ?? 0), 0); if (empty.length < n && !SIGNED.has(k) && !(rest / x > 0)) continue;
      for (const i of empty) v[k][i] = rest / empty.length; if (empty.length > 1) (est[k] ??= []).push(...empty); } });

  for (const k of CONTINUING) { for (const i of blank) v[k][i] = null; if (est[k]) { est[k] = est[k].filter((i) => !blank.includes(i)); if (!est[k].length) delete est[k]; } }
  v.gp = v.gp.map((x, i) => (x > v.rev[i] * 1.001 && v.rev[i] > 0 ? null : x));

  // ---- what the company has and owes at the end of a quarter ----
  const held = once((tag) => { const m = new Map(P(tag).filter((p) => !p.start).map((p) => [p.end, p])); return arr((e, i) => (real[i] ? on(m, e)?.val ?? null : null)); }), have = (...tags) => tags.map(held).reduce(or);
  const bonds = held("DebtSecuritiesCurrent"), liquid = or(have("MarketableSecuritiesCurrent", "ShortTermInvestments", "AvailableForSaleSecuritiesDebtSecuritiesCurrent", "AvailableForSaleSecuritiesCurrent", "DebtSecuritiesAvailableForSaleExcludingAccruedInterestCurrent"), or(add0(bonds, held("EquitySecuritiesFvNi")).map((x, i) => (bonds[i] == null ? null : x)), have("HeldToMaturitySecuritiesCurrent", "OtherShortTermInvestments")));
  const cash = or(held("CashCashEquivalentsAndShortTermInvestments"), have("CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents", "Cash", "CashAndDueFromBanks", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalentsIncludingDisposalGroupAndDiscontinuedOperations").map((x, i) => (x == null ? null : x + (liquid[i] ?? 0))));
  const longer = have("MarketableSecuritiesNoncurrent", "AvailableForSaleSecuritiesDebtSecuritiesNoncurrent", "AvailableForSaleSecuritiesNoncurrent");
  const assets = held("Assets"), fits = (x, i) => assets[i] == null || x <= assets[i];
  v.cash = cash.map((x, i) => (x == null ? null : fits(x + (longer[i] ?? 0), i) ? x + (longer[i] ?? 0) : fits(x, i) ? x : x - (liquid[i] ?? 0)));
  const dueNow = have("LongTermDebtCurrent", "LongTermDebtAndCapitalLeaseObligationsCurrent", "ConvertibleDebtCurrent", "ConvertibleNotesPayableCurrent", "NotesPayableCurrent"), later = have("LongTermDebtNoncurrent", "LongTermDebtAndCapitalLeaseObligations", "ConvertibleDebtNoncurrent", "ConvertibleLongTermNotesPayable", "SeniorLongTermNotes", "LongTermNotesPayable");
  const shortLoans = have("CommercialPaper", "ShortTermBorrowings"), soon = or(held("DebtCurrent"), add0(dueNow, shortLoans)), total = have("LongTermDebt", "DebtLongtermAndShorttermCombinedAmount", "DebtAndCapitalLeaseObligations", "NotesPayable", "NotesAndLoansPayable");
  v.ta = assets;
  // totals that cover every kind of debt, and labels that cover one kind only
  const and = (a, b) => a.map((x, i) => (x == null ? null : x + (b[i] ?? 0))), wholes = [and(held("LongTermDebt"), shortLoans), and(held("LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities"), shortLoans), held("DebtLongtermAndShorttermCombinedAmount"), held("DebtAndCapitalLeaseObligations")];
  const kinds = ONE_KIND.map(held), lines = have("LongTermDebtNoncurrent", "LongTermDebtAndCapitalLeaseObligations"), carried = held("DebtInstrumentCarryingAmount");
  // no debt under any label within about nine months means no debt; debt under a label we cannot add up is left unknown
  const owing = Object.keys(F).filter((t) => t === "SecuritiesSoldUnderAgreementsToRepurchase" || (OWED.test(t) && !NOT_OWED.test(t))).flatMap((t) => P(t).filter((p) => !p.start && p.val > 0).map((p) => day(p.end)));
  v.debt = arr((e, i) => {
    const parts = later[i] != null ? later[i] + (soon[i] ?? 0) : total[i] != null ? total[i] + (shortLoans[i] ?? 0) : soon[i], whole = Math.max(...wholes.map((w) => w[i] ?? 0)), sum = whole > 1.25 * (parts ?? 0) ? whole : parts;
    if (sum == null) return v.ta[i] != null && !owing.some((d) => Math.abs(d - day(e)) < 280) ? 0 : null;
    return Math.max(...kinds.map((k) => k[i] ?? 0), lines[i] != null || whole ? 0 : carried[i] ?? 0) > 1.25 * sum ? null : sum; });
  const deposits = held("Deposits"), bank = v.ta.some((x, i) => i > v.ta.length - 6 && deposits[i] > 0.15 * x);
  v.rec = have("AccountsReceivableNetCurrent", "ReceivablesNetCurrent", "AccountsNotesAndLoansReceivableNetCurrent"); v.inv = have("InventoryNet"); v.ca = held("AssetsCurrent"); v.cl = held("LiabilitiesCurrent"); v.gw = held("Goodwill");
  v.ppe = have("PropertyPlantAndEquipmentNet", "PropertyPlantAndEquipmentAndFinanceLeaseRightOfUseAssetAfterAccumulatedDepreciationAndAmortization"); v.eq = have("StockholdersEquity", "PartnersCapital", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest");
  const owners = have("StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest", "PartnersCapitalIncludingPortionAttributableToNoncontrollingInterest", "StockholdersEquity", "PartnersCapital"); v.tl = or(held("Liabilities"), v.ta.map((x, i) => (x == null || owners[i] == null ? null : x - owners[i])));
  const running = totals.flatMap((p, j) => { const i = where(p.end), n = Math.round(span(p) / 91.3); return n > 3 || i < n || (f0 + i - n + 1) % 4 || Math.abs(day(p.start) - day(chain[i - n]) - 1) > 10 ? [] : Object.keys(byTotal).filter((k) => byTotal[k][j] != null).map((k) => [k, chain[i], n, round(byTotal[k][j] / 1e6, 1000)]); });      // years to date
  v.cx = v.cx.map((x, i) => (x < 0 && v.rev[i] > 0 && -x > 0.01 * v.rev[i] ? null : x));      // spending cannot be less than nothing
  for (const o of [v, byYear]) for (const k of Object.keys(o)) o[k] = o[k].map((x) => (x == null || Number.isNaN(x) ? null : round(x / 1e6, 1000)));

  // ---- per share, on today's share count ----
  const fronts = dei.EntityCommonStockSharesOutstanding?.units?.shares ?? [], cover = fronts.reduce((a, r) => (!a || r.end > a.end || (r.end === a.end && r.filed > a.filed) ? r : a), null);
  const recent = chain.at(-Math.min(6, N)), latest = (t, unit) => rows(t, unit).filter((r) => r.end >= recent && r.start && isQuarter(span(r))).at(-1), partners = (t) => /LimitedPartnership/.test(t) && cover && !(latest(t, "shares").val / cover.val > 0.4 && latest(t, "shares").val / cover.val < 2.5);      // units a few partners hold in a subsidiary
  const pickTag = (tags, unit) => tags.find((t) => latest(t, unit) && !(unit === "shares" && partners(t))), shareTag = pickTag(DILUTED, "shares"), epsTag = pickTag(EPS, "USD/shares");
  const ev = splitEvents(DILUTED.flatMap((t) => rows(t, "shares").filter((r) => r.start && report(r)).map((r) => ({ ...r, start: t + r.start }))), epsTag ? rows(epsTag, "USD/shares").filter((r) => r.start && report(r)) : [], fronts), factor = (filed) => ev.reduce((p, x) => (filed < x.hi ? p * x.f : p), 1);
  const per = (tag, unit, put) => { const q = new Map(), y = new Map(); for (const p of periods(rows(tag, unit))) if (p.start) { const x = put(p.val, factor(p.filed)); if (isQuarter(span(p))) q.set(p.end, x); else if (isYear(span(p))) y.set(p.end, x); } return { q, y }; };
  // a front page that counts one class of shares only: time after time far fewer than the average for the quarter before it
  const basic = new Map(rows(DILUTED[3], "shares").filter((r) => r.start && isQuarter(span(r))).map((r) => [r.end, r.val * factor(r.filed)])), part = chain.slice(-3).map((e) => { const c = fronts.filter((r) => day(r.end) >= day(e) && day(r.end) - day(e) < 75).at(-1); return c && (c.val * factor(c.filed)) / on(basic, e); }).filter((x) => x > 0.02 && x < Infinity), oneClass = part.length > 1 && part.every((x) => x < 0.75);
  const so = cover && !oneClass && cover.val > 0 && day(chain.at(-1)) - day(cover.end) < 60 ? [round((cover.val * factor(cover.filed)) / 1e6, 1000), cover.end] : null;
  const S = shareTag ? per(shareTag, "shares", (x, f) => (x * f) / 1e6) : null, E = epsTag ? per(epsTag, "USD/shares", (x, f) => x / f) : null;
  if (S) { // counts filed in thousands or millions instead of units
    const mid = (a) => a.sort((x, y) => x - y)[a.length >> 1], hint = E ? chain.map((e, i) => { const x = on(E.q, e); return Math.abs(x ?? 0) >= 0.05 && v.ni[i] / x > 0 ? v.ni[i] / x : null; }).filter(Boolean) : [], size = so?.[0] ?? (hint.length > 2 ? mid(hint) : mid([...S.q.values()]));
    for (const m of [S.q, S.y]) for (const [e, x] of m) if (!(x / size > 0.01 && x / size < 100)) { const f = [1e3, 1e6, 1e-3, 1e-6].find((k) => (x * k) / size > 0.1 && (x * k) / size < 10); if (f) m.set(e, x * f); else m.delete(e); } }
  // Companies file no separate fourth quarter. Its share count sits between the quarters on either side, and its earnings leave out what the other
  // three quarters left out (preferred dividends); where they did, the middle of three ways of working it out is used.
  // Checked against 4,522 published fourth quarters: 82% within a cent, 88% within two.
  const three = (T, i) => { if (i < 3) return null; const q = [3, 2, 1].map((k) => on(T.q, chain[i - k])); return q.some((x) => x == null) ? null : q; };
  if (S) v.sh = arr((e, i) => { const x = on(S.q, e); if (x != null) return x; const y = on(S.y, e), next = i + 1 < N ? on(S.q, chain[i + 1]) : null, q = three(S, i);
    if (y == null || !q) return y; const z = next != null ? (q[2] + next) / 2 : 4 * y - q[0] - q[1] - q[2]; return Math.abs(z / y - 1) < 0.2 ? z : y; });
  if (E) { // earnings per share with a misplaced decimal point
    const odd = (x, n, s) => n != null && s > 0 && Math.abs(x) > 20 * Math.abs(n / s) + 1; for (const [e, x] of E.q) { const i = where(e); if (i >= 0 && odd(x, v.ni[i], v.sh?.[i])) E.q.delete(e); }
    for (const [e, x] of E.y) { const n = on(Y("NetIncomeLoss"), e)?.val; if (S && n != null && odd(x, n / 1e6, on(S.y, e))) E.y.delete(e); } }
  if (E) v.eps = arr((e, i) => { const x = on(E.q, e); if (x != null) return round(x, 1e4); const y = on(E.y, e), q = three(E, i); if (y == null || !q) return null;
    const n = [3, 2, 1].map((k) => v.ni[i - k]), s = [3, 2, 1].map((k) => v.sh?.[i - k]); if (v.ni[i] == null || !(v.sh?.[i] > 0) || [...n, ...s].some((a) => a == null)) return round(y - q[0] - q[1] - q[2], 1e4);
    const plain = v.ni[i] / v.sh[i], left = n.reduce((t, a, k) => t + a - q[k] * s[k], 0) / 3; if (Math.abs(left) <= 0.012 * (Math.abs(n[0] + n[1] + n[2]) / 3)) return round(plain, 1e4);
    const sy = on(S.y, e), ways = [(v.ni[i] - left) / v.sh[i], y - q[0] - q[1] - q[2], sy == null ? plain : (y * sy - q.reduce((t, a, k) => t + a * s[k], 0)) / v.sh[i]]; return round(ways.sort((c, d) => c - d)[1], 1e4); });
  // some companies file these only by class of share; one can then be worked out from the other
  const infer = (k, f) => { const got = arr((e, i) => (v[k]?.[i] != null || v.ni[i] == null ? null : f(i))); if (got.every((x) => x == null)) return; got.forEach((x, i) => x != null && (est[k] ??= []).push(i)); v[k] = v[k] ? or(v[k], got) : got; };
  infer("sh", (i) => (Math.abs(v.eps?.[i] ?? 0) >= 0.2 && v.ni[i] / v.eps[i] > 0 ? v.ni[i] / v.eps[i] : null)); 
  infer("sh", (i) => { let a = i, b = i; while (a >= 0 && v.sh?.[a] == null) a--; while (b < N && v.sh?.[b] == null) b++; return a >= 0 && b < N && b - a <= 4 ? v.sh[a] + ((v.sh[b] - v.sh[a]) * (i - a)) / (b - a) : null; });
  infer("eps", (i) => (v.sh?.[i] > 0 ? round(v.ni[i] / v.sh[i], 1e4) : null));
  if (v.sh) v.sh = v.sh.map((x) => (x == null ? null : round(x, 1000)));

  // ---- whole fiscal years, kept only where the four quarters do not add up to the figure in the annual report ----
  const y = { eps: {} }; if (E) for (const [e, x] of E.y) if (day(e) >= day(chain[0])) y.eps[nameOf(e)] = round(x, 1e4);
  whole.forEach((e, j) => { const i = where(e); for (const k of Object.keys(byYear)) { const x = byYear[k][j]; if (x == null) continue; const q = v[k].slice(i - 3, i + 1); if (q.some((a) => a == null) || Math.abs(q[0] + q[1] + q[2] + q[3] - x) > 0.0021) (y[k] ??= {})[nameOf(e)] = x; } });

  const gave = (x, shown) => x?.val > 0 && close(x.val / 1e6, shown, 0.001), labels = REVENUE.filter((t) => rows(t).length && (chain.some((e, i) => v.rev[i] > 0 && gave(on(Q(t), e), v.rev[i])) || whole.some((e, j) => byYear.rev[j] > 0 && gave(on(Y(t), e), byYear.rev[j]))));
  for (const k of Object.keys(v)) if (v[k].every((x) => x == null)) delete v[k];
  return { cik: +file.cik, ...info, e: chain, s0, f0, v, y, ...(Object.keys(est).length && { est }), ...(so && { so }), ...(bank && { bank }), labels, running };
}
