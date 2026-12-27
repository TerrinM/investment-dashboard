// Turns one company's SEC "company facts" file into up to seven years of clean quarterly figures.
// Money is in $ millions, shares in millions, per-share figures in dollars on today's share count.
const KEEP = 28, DAY = 864e5;
const day = (d) => Date.parse(d) / DAY, iso = (n) => new Date(n * DAY).toISOString().slice(0, 10), near = (a, b) => Math.abs(day(a) - day(b)) <= 10;
const span = (r) => day(r.end) - day(r.start) + 1, isQuarter = (n) => n >= 75 && n <= 125, isYear = (n) => n >= 350 && n <= 380;
const annual = (r) => r.form.startsWith("10-K"), report = (r) => /^(10-[KQ]|8-K)/.test(r.form);
const close = (a, b, tol = 0.03) => Math.abs(a / b - 1) <= tol, off = (a, b) => Math.abs(Math.log(a / b));
const round = (v, n) => Math.round(v * n) / n, key = (r) => (r.start ?? "") + "|" + r.end;

/** One entry for every period, with all its filings, oldest first; the latest one counts. Rolling twelve-month totals in quarterly reports,
    a year's figure filed again as that of its second half, and anything outside the financial reports, are left out. */
function periods(rows) {
  const m = new Map();
  for (const r of rows.filter(report).sort((a, b) => (a.filed < b.filed ? -1 : a.filed > b.filed ? 1 : 0))) {
    if (r.start && r.form.startsWith("10-Q") && isYear(span(r))) continue;
    const p = m.get(key(r)); if (p) { p.all.push(r); p.val = r.val; p.filed = r.filed; } else m.set(key(r), { start: r.start, end: r.end, val: r.val, filed: r.filed, all: [r] });
  }
  const all = [...m.values()], years = all.filter((p) => p.start && isYear(span(p)));
  return all.filter((p) => !(p.start && p.val && span(p) > 125 && !isYear(span(p)) && years.some((y) => y.end === p.end && y.val === p.val && all.some((x) => x.start && x.val && span(x) < 300 && near(x.start, y.start)))));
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
  const front = [...covers].sort((a, b) => (a.filed < b.filed ? -1 : 1)), log = (x) => Math.abs(Math.log(x)), like = (x, f, tol) => log(x / f) < tol, jumps = front.slice(1).map((b, i) => ({ f: b.val / front[i].val, lo: front[i].filed, hi: b.filed })).filter((x) => log(x.f) > 0.34 && log(x.f) < Math.log(200));
  // an uneven ratio, after fractions of shares were bought back, counts when the front page moves by the same one
  const found = [], pairs = [], uneven = (x, lo, hi) => { const j = jumps.find((k) => k.lo >= lo && k.hi <= hi && like(x, k.f, 0.02)); return j ? { ...j } : null; };
  const scan = (rows, size, tol) => { const by = new Map(); for (const r of rows) (by.get(key(r)) ?? by.set(key(r), []).get(key(r))).push(r);
    for (const list of by.values()) { list.sort((a, b) => (a.filed < b.filed ? -1 : 1)); for (let i = 1; i < list.length; i++) { const a = list[i - 1], b = list[i], lo = a.filed, hi = b.filed; if (lo === hi || !(a.val * b.val > 0)) continue; const x = size(a.val, b.val), f = tol ? [2, 3, 4, 5, 10, 20].flatMap((n) => [n, 1 / n]).find((n) => Math.abs(x / n - 1) < tol) : ratio(x), one = f ? { f, lo, hi, exact: true } : tol ? null : uneven(x, lo, hi); pairs.push({ x, lo, hi }); if (one) found.push(one); } } };
  scan(shareRows, (a, b) => b / a);
  if (!found.length) { const counted = pairs.splice(0), other = (x) => { const near = counted.filter((p) => p.lo < x.hi && x.lo < p.hi); return near.length && !near.some((p) => [1, 1e3, 1e6].some((k) => like(p.x, x.f * k, 0.05) || like(p.x, x.f / k, 0.05))); };
    scan(epsRows.filter((r) => Math.abs(r.val) >= 0.25), (a, b) => a / b, 0.04); if (found.length < 2 || found.some(other)) found.length = 0; }   // one restated figure can look like a split; two or more do not, unless share counts filed again at that time stayed as they were
  const ev = [];
  for (const x of found.sort((a, b) => (a.hi < b.hi ? -1 : 1))) {
    const same = ev.find((y) => Math.abs(y.f / x.f - 1) < 0.01 && x.lo < y.hi && y.lo < x.hi);
    if (same) { if (x.lo > same.lo) same.lo = x.lo; if (x.hi < same.hi) same.hi = x.hi; if (x.exact && !same.exact) Object.assign(same, { f: x.f, exact: true }); } else ev.push({ ...x });
  }
  for (const x of ev) { const seen = pairs.filter((p) => like(p.x, x.f, 0.05) && p.lo < x.hi && x.lo < p.hi); x.n = seen.length;
    const at = jumps.find((j) => j.lo >= x.lo && j.hi <= x.hi && Math.abs(j.f / x.f - 1) < 0.08); if (at) { x.lo = at.lo; x.hi = at.hi; x.dated = true; continue; }   // the cover count jumps in the first report after the split
    for (const p of seen) if (p.lo < x.hi && x.lo < p.hi) { if (p.lo > x.lo) x.lo = p.lo; if (p.hi < x.hi) x.hi = p.hi; } }      // otherwise it lies between the last report on the old count and the first one on the new
  // one or two figures filed again on another scale are a typing error or a new way of counting, and no split, when the count on the front pages (without one: the average for each report's own quarter) stays where it was
  const own = front.length ? front : shareRows.filter((r) => isQuarter(span({ ...r, start: r.start.slice(-10) })) && day(r.filed) - day(r.end) < 100).sort((a, b) => (a.filed < b.filed ? -1 : 1));
  const real = (x) => { if (x.n > 2) return true; const from = own.findLast((r) => r.filed < x.lo) ?? own.find((r) => r.filed === x.lo), to = own.find((r) => r.filed >= x.hi), run = own.filter((r) => r.filed >= from?.filed && r.filed <= to?.filed); if (run.length < 2) return true;
    const move = run.at(-1).val / run[0].val; return (front.length && run.slice(1).some((r, i) => like(r.val / run[i].val, x.f, 0.35))) || (x.n > 1 ? run.some((r) => log(r.val / run[0].val) > 0.35) : log(move) >= log(move / x.f)); };
  const sure = ev.filter(real), heads = [...Map.groupBy(shareRows, (r) => r.filed).values()].map((rs) => rs.reduce((a, b) => (b.end > a.end || (b.end === a.end && b.start.slice(-10) > a.start.slice(-10)) ? b : a))).sort((a, b) => (a.filed < b.filed ? -1 : 1));
  for (const x of sure) if (!x.dated) { const turn = heads.slice(1).map((b, i) => ({ f: b.val / heads[i].val, lo: heads[i].filed, hi: b.filed })).filter((h) => h.lo >= x.lo && h.hi <= x.hi && like(h.f, x.f, 0.35)); if (turn.length === 1) Object.assign(x, { lo: turn[0].lo, hi: turn[0].hi }); }      // the count each report gives for its own latest period tells which two these are
  // a figure filed again only after two splits shows both at once; keep the separate ones
  return sure.filter((x) => { const inside = sure.filter((y) => y !== x && y.lo >= x.lo && y.hi <= x.hi); return inside.length < 2 || Math.abs(inside.reduce((p, y) => p * y.f, 1) / x.f - 1) > 0.02; });
}

// ---- the labels companies file each figure under ----
const REVENUE = ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueNet", "RegulatedAndUnregulatedOperatingRevenue", "RealEstateRevenueNet", "SalesRevenueGoodsNet", "GrossInvestmentIncomeOperating"];
const LENDING = "InterestIncomeExpenseNet", INTEREST = "InterestAndDividendIncomeOperating", OTHER = "NoninterestIncome", OCF = "NetCashProvidedByUsedInOperatingActivities", ANCHORS = ["NetIncomeLoss", "ProfitLoss", ...REVENUE, OCF];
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
function flows(get, orNone, profit) {
  const v = {}, dep = get("Depreciation"), amort = get("AmortizationOfIntangibleAssets"), splitUp = amort.some((x) => x != null);
  v.rev = or(or(get("RevenuesNetOfInterestExpense"), get.total(...REVENUE, [LENDING, OTHER])), get(INTEREST));
  v.cost = get("CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold");
  v.gp = get("GrossProfit");
  v.rd = get("ResearchAndDevelopmentExpense", "ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost", "ResearchAndDevelopmentExpenseSoftwareExcludingAcquiredInProcessCost");
  v.sga = or(get("SellingGeneralAndAdministrativeExpense"), plus(get("SellingAndMarketingExpense"), get("GeneralAndAdministrativeExpense")));
  v.oi = get("OperatingIncomeLoss"); v.pti = get(...PRETAX); v.tax = get("IncomeTaxExpenseBenefit");
  v.ni = get("NetIncomeLoss", ...profit);
  v.ocf = get(OCF, OCF + "ContinuingOperations"); v.cx = get(...CAPEX);
  v.da = or(get("DepreciationDepletionAndAmortization", "DepreciationAmortizationAndAccretionNet", "DepreciationAndAmortization"), dep.map((x, i) => (x == null ? null : amort[i] != null ? x + amort[i] : splitUp ? null : x)));
  v.sbc = get("ShareBasedCompensation", "AllocatedShareBasedCompensationExpense");
  v.bb = orNone(BUYBACKS); v.dv = orNone(DIVIDENDS);
  return v;
}

const TOTAL = { 1060391: "RevenueFromContractWithCustomerExcludingAssessedTax" };      // Republic Services: "Revenues" counts what its divisions sell each other
const PROFITS = ["OperatingIncomeLoss", ...PRETAX], SPENT = ["CostsAndExpenses", "OperatingExpenses", "BenefitsLossesAndExpenses", "OperatingCostsAndExpenses"], COST = ["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold"];
/** Which label has the total revenue, where a report gives different figures under several: the one that equals costs plus profit. `inReport` has it for each report that settles it; `best` is
    for the others: the label that has it nearly everywhere else, or, where costs and profit hardly ever tell, "Revenues", unless it is far smaller. Only the last seven years count. */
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
  const top = REVENUE.filter((t) => won[t] >= 0.2 * seen[t]).sort((a, b) => won[b] - won[a])[0], best = top ? (won[top] >= 3 && won[top] >= 3 * (lost[top] ?? 0) ? top : null) : seen[REVENUE[0]] >= 8 && fair >= 0.9 * seen[REVENUE[0]] ? REVENUE[0] : null;
  return { best, inReport };
}

const COMMON = "NetIncomeLossAvailableToCommonStockholdersBasic", OWN = ["NetIncomeLoss", "ProfitLoss", COMMON], TAX = "IncomeTaxExpenseBenefit", CASH = "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents", FX = "EffectOfExchangeRateOn";
/** Figures filed without their minus sign, or with a stray one. */
function signs(usd, set) {
  const flow = (t) => usd(t).filter((r) => r.start), newest = (rs) => rs.reduce((a, b) => (b.filed >= a.filed ? b : a)), flip = (t, wrong) => { const all = usd(t); if (all.some(wrong)) set(t, all.map((r) => (wrong(r) ? { ...r, val: -r.val } : r))); };
  // within one report, cash from operations, investing and financing adds up to the change in cash
  const id = (r) => r.accn + key(r), given = (...tags) => { const ms = tags.map((t) => new Map(flow(t).map((r) => [id(r), r.val]))); return (r) => ms.map((m) => m.get(id(r))).find((x) => x != null); };
  const invested = given("NetCashProvidedByUsedInInvestingActivities"), financed = given("NetCashProvidedByUsedInFinancingActivities"), abroad = given(FX + CASH, FX + CASH + "IncludingDisposalGroupAndDiscontinuedOperations", FX + "CashAndCashEquivalents");
  const change = given(CASH + "PeriodIncreaseDecreaseIncludingExchangeRateEffect", CASH + "PeriodIncreaseDecreaseExcludingExchangeRateEffect", "CashAndCashEquivalentsPeriodIncreaseDecrease", CASH + "IncludingDisposalGroupAndDiscontinuedOperationsPeriodIncreaseDecreaseIncludingExchangeRateEffect");
  flip(OCF, (r) => { const [i, f, d] = [invested(r), financed(r), change(r)], e = abroad(r) ?? 0; if (!r.start || !r.val || i == null || f == null || d == null) return false;
    const room = 0.004 * Math.max(Math.abs(r.val), Math.abs(i), Math.abs(f)) + 1e3, fits = (x) => [0, e, -e].some((z) => Math.abs(x + i + f + z - d) <= room); return Math.abs(r.val) > 3 * room && !fits(r.val) && fits(-r.val); });
  // the same figure filed once with and once without a minus sign: the others tell which is right
  const sure = {}, odd = {}, tags = [...OWN, ...PRETAX, TAX, "OperatingIncomeLoss", OCF, OCF + "ContinuingOperations"];
  for (const t of tags) { const g = new Map(); sure[t] = new Map(); odd[t] = []; for (const r of flow(t)) (g.get(key(r)) ?? g.set(key(r), []).get(key(r))).push(r); for (const [k, rs] of g) { const r = newest(rs); if (r.val && rs.some((x) => x.val === -r.val)) odd[t].push(rs); else sure[t].set(k, r); } }
  const said = (list, k) => list.map((t) => sure[t].get(k)?.val).find((x) => x != null), next = (a, b) => Math.abs(day(a) + 1 - day(b)) < 3;
  for (const t of tags) { const known = sure[t], right = new Map(), signOf = (rs) => { const { start, end, val } = newest(rs), a = Math.abs(val), k = key(rs[0]), all = [...known.values()], is = (x) => (close(x, a, 0.005) ? 1 : close(x, -a, 0.005) ? -1 : 0);
      for (const c of all) { const less = c.end === end && c.start < start && all.find((x) => x.start === c.start && next(x.end, start)), more = c.start === start && c.end < end && all.find((x) => x.end === end && next(c.end, x.start)), s = less ? is(c.val - less.val) : more ? is(c.val + more.val) : 0; if (s) return s; }      // part of a running total
      const left = said(["ProfitLoss", "NetIncomeLoss"], k), before = said(PRETAX, k), tax = said([TAX], k), other = OWN.includes(t) ? OWN.filter((u) => u !== t).map((u) => sure[u].get(k)?.val).find((x) => Math.abs(x) > 0.5 * a && Math.abs(x) < 2 * a) : null; if (other) return Math.sign(other);
      if (before != null) { const s = OWN.includes(t) && tax != null ? is(before - tax) : t === TAX && left != null ? is(before - left) : 0; if (s) return s; }
      if (PRETAX.includes(t) && Math.abs(left) > 0.3 * a) return Math.sign(left);
      const beside = [all.filter((x) => x.start === start && x.end < end).sort((x, y) => (x.end < y.end ? 1 : -1))[0], all.filter((x) => x.start === start && x.end > end && span(x) < 380).sort((x, y) => (x.end < y.end ? -1 : 1))[0]].filter(Boolean), far = (s) => beside.reduce((z, x) => z + Math.abs(s * a - x.val), 0), p = far(1), m = far(-1);
      if (beside.length && Math.min(p, m) < (t.startsWith(OCF) ? 0.3 : 0.6) * Math.max(p, m)) return p < m ? 1 : -1;      // close to the totals right before and after it
      const votes = (s) => new Set(rs.filter((r) => r.val === s * a).map((r) => r.accn)).size; return Math.sign(votes(1) - votes(-1)) || Math.sign(val); };
    for (const rs of odd[t].sort((a, b) => Math.round(span(b[0]) / 91.3) - Math.round(span(a[0]) / 91.3) || (a[0].start < b[0].start ? -1 : 1))) { const r = newest(rs), val = signOf(rs) * Math.abs(r.val); right.set(key(r), val); known.set(key(r), { ...r, val }); }
    if (right.size) flip(t, (r) => r.start && r.val && r.val === -right.get(key(r))); }
  const paid = new Set(flow("ShareBasedCompensation").filter((r) => r.val > 0).map((r) => key(r) + r.val)); flip("ShareBasedCompensation", (r) => r.start && r.val < 0 && paid.has(key(r) + -r.val));
}

// lines that hardly ever have the same exact amount twice
const EXACT = [...OWN, ...REVENUE, OCF, ...PRETAX, TAX, ...COST, "GrossProfit", "OperatingIncomeLoss", "CostsAndExpenses", "ResearchAndDevelopmentExpense", "SellingGeneralAndAdministrativeExpense", "GeneralAndAdministrativeExpense", "ShareBasedCompensation", "CashAndCashEquivalentsAtCarryingValue", CASH,
  "Assets", "AssetsCurrent", "Liabilities", "LiabilitiesCurrent", "StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest", "PartnersCapital", "PartnersCapitalIncludingPortionAttributableToNoncontrollingInterest", "InventoryNet", "AccountsReceivableNetCurrent", "ReceivablesNetCurrent", "PropertyPlantAndEquipmentNet"];
/** The filings without the figures that a report puts under the wrong dates, such as last summer's loss under last winter: the exact amount is that of another period, in as many reports or
    more, and this period has a figure of its own. A few digits can be the same by chance, so they count only in a quarterly report that has no reason to show the period at all. Where two
    lines of a report are the same other period's, all it says about those dates goes. */
function rightDates(F) {
  const group = (rs, f) => { const m = new Map(); for (const r of rs) (m.get(f(r)) ?? m.set(f(r), []).get(f(r))).push(r); return m; }, reports = (rs) => new Set(rs.map((r) => r.accn)).size, short = (r) => String(Math.abs(r.val)).replace(/0+$/, "").length < 5;
  const usd = (t) => (F[t]?.units?.USD ?? []).filter(report), last = new Map(), wrong = new Set(), column = new Map(), id = (r) => r.accn + key(r); for (const t of EXACT) for (const r of usd(t)) if (!(last.get(r.accn) > r.end)) last.set(r.accn, r.end);
  const past = (r) => r.form.startsWith("10-Q") && day(last.get(r.accn)) - day(r.end) > (r.start ? 288 : 380) + 92 * (+r.fp?.[1] || 3);      // before everything a quarterly report compares itself with
  for (const t of EXACT) { const told = group(usd(t), key), twice = [...group(usd(t).filter((r) => r.val), (r) => r.val).values()].map((rs) => group(rs, key)).filter((m) => m.size > 1); if (!twice.length) continue;
    const others = (rs) => told.get(key(rs[0])).map((r) => r.val).filter((x) => !close(x, rs[0].val, 0.005)), now = [...told.values()].map((rs) => rs.reduce((a, b) => (b.filed >= a.filed ? b : a)));
    for (const m of twice) for (const rs of m.values()) { const p = rs[0], shown = (q) => rs.every((r) => q.end <= r.filed && day(r.filed) - day(q.end) < (annual(r) ? 1200 : p.start ? 620 : 700));
      const homes = [...m.values()].filter(([q]) => !p.start === !q.start && shown(q) && (p.start ? q.end !== p.end && !(near(q.end, p.end) && near(q.start, p.start)) : !near(q.end, p.end))).sort((a, b) => reports(b) - reports(a)), more = homes.length && reports(homes[0]) - reports(rs);
      if (!homes.length || (short(p) && !rs.every((r) => past(r) && homes.some((qs) => qs.some((x) => x.accn === r.accn))))) continue;
      const own = others(rs), theirs = others(homes[0]), year = now.find((y) => y.start && isYear(span(y)) && near(y.end, p.end)), nine = year && p.start && now.find((x) => x.start && near(x.start, year.start) && near(x.end, p.start));
      const elsewhere = own.length ? own.some((x) => !theirs.some((y) => close(x, y, 0.005))) && (more > 0 || (more === 0 && !theirs.length)) : more > 0 && nine && isQuarter(span(p)) && !close(year.val - nine.val, p.val);      // a fourth quarter seldom has one: the year tells
      if (elsewhere) for (const r of rs) { wrong.add(r); (column.get(id(r)) ?? column.set(id(r), new Set()).get(id(r))).add(key(homes[0][0])); } } }
  if (!wrong.size) return F;
  const lines = (k, home) => EXACT.filter((t) => { const rows = usd(t), there = new Set(rows.filter((r) => key(r) === home).map((r) => r.val)); return rows.some((r) => r.val && id(r) === k && there.has(r.val)); }).length;
  const all = new Set([...column].filter(([k, homes]) => [...homes].some((home) => lines(k, home) > 1)).map(([k]) => k)), keep = (r) => !wrong.has(r) && !all.has(id(r));
  return Object.fromEntries(Object.entries(F).map(([t, x]) => [t, { ...x, units: Object.fromEntries(Object.entries(x.units).map(([u, rows]) => [u, rows.every(keep) ? rows : rows.filter(keep)])) }]));
}

/** Mistakes in the filings that can be told from the figures themselves. */
function repaired(F, cik) {
  const out = { ...rightDates(F) }, usd = (t) => out[t]?.units?.USD ?? [], set = (t, rows) => { out[t] = { ...out[t], units: { ...out[t]?.units, USD: rows } }; }, flow = (t) => usd(t).filter((r) => r.start), id = (r) => r.accn + key(r);
  signs(usd, set);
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
  // a bank whose other income is filed in two parts only, or its net interest income under another name
  const ids = (t) => new Set(flow(t).map(id)), add = (t, rows) => { const there = ids(t), more = rows.filter((r) => !there.has(id(r))); if (more.length) set(t, [...usd(t), ...more]); };
  const rest = new Map(flow("RevenueNotFromContractWithCustomer").map((r) => [id(r), r.val])), lent = ids(INTEREST); add(OTHER, flow(REVENUE[1]).filter((r) => rest.has(id(r)) && lent.has(id(r))).map((r) => ({ ...r, val: r.val + rest.get(id(r)) })));
  const fees = ids(OTHER); add(LENDING, flow("InterestRevenueExpenseNet").filter((r) => fees.has(id(r))));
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
  // a company that lets its buildings and has given no total for more than a year: the rent is its revenue, not the small fees beside it
  const rent = flow("OperatingLeaseLeaseIncome").filter((r) => r.val > 0), last = Math.max(...rent.map((r) => day(r.filed))), late = (r) => day(r.filed) > last - 450, rate = (r) => r.val / span(r), least = (l) => 0.2 * l.map(rate).sort((a, b) => a - b)[l.length >> 1], now = least(rent.filter(late)), ever = least(rent), part = (r) => r.start && rate(r) < ever;
  if (usd("RealEstateInvestmentPropertyNet").some(late) && [LENDING, INTEREST, ...REVENUE].every((t) => flow(t).every((r) => !late(r) || rate(r) < now))) { for (const t of REVENUE) if (usd(t).length) set(t, usd(t).filter((r) => !part(r))); add(REVENUE[0], rent.filter((r) => !part(r))); }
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
    earlier, the two figures that can be compared for growth; 0 where there are none. `hand`: a share count found by hand, [millions, day]. */
export function extract(file, info = {}, hand) {
  const F = repaired(file.facts["us-gaap"] ?? {}, +file.cik), facts = { ...file, facts: { ...file.facts, "us-gaap": F } }, one = read(facts, info, { hand }); if (!one) return null;
  const { labels, running, ...first } = one; if (!labels.length) return first;
  const list = (t) => periods(F[t]?.units?.USD ?? []).filter((p) => p.start && span(p) >= 75 && span(p) <= 380), lists = labels.map(list), dates = newFootings(labels.map((t) => implied(list(t), (a, b) => a.val > 0 && b.val > 0 && !close(a.val, b.val))), REVENUE.map(list)), era = (filed) => { let k = 0; while (dates[k] <= day(filed)) k++; return k; };
  const told = labels.map((t) => quarters(implied(list(t), (a, b) => era(b.filed) > era(a.filed)), era)), same = (x, shown) => x > 0 && close(x / 1e6, shown, 0.001); let r = first;
  const stands = (rec, i) => new Set(told.flatMap((q) => [...(on(q, rec.e[i])?.eras ?? [])].filter(([, x]) => same(x, rec.v.rev?.[i])).map(([k]) => k)));      // the footings a quarter's figure stands on
  if (dates.length) {
    const plain = lists.map((ps) => quarters(ps)), mine = r.e.map((e, i) => { const n = plain.findIndex((q) => same(on(q, e)?.val, r.v.rev?.[i])); return n < 0 ? null : on(told[n], e); }), drop = [], blank = []; let low = Infinity, ref;
    for (let i = mine.length - 1; i >= 0; i--) { const x = mine[i]; if (!x) continue; if (!x.eras.size) { blank.push(i); continue; }
      const now = Math.max(...x.eras.keys()), b = x.eras.get(now); if (now <= low) { low = now; ref = b; continue; }      // on a newer footing than a quarter after it: back to where that one stands
      const was = Math.max(...[...x.eras.keys()].filter((k) => k <= low)), a = x.eras.get(was); if (a > 0 && !close(a, b) && (was === low || off(a, ref) < off(b, ref))) drop.push({ end: r.e[i], from: dates[low] }); }
    const alone = new Map(), again = () => { ({ labels: r.labels, running: r.running, ...r } = read(facts, info, { era, drop, blank, alone, hand })); }; again();
    const mixed = (r.est?.rev ?? []).filter((i) => { const totals = lists.flat().map((p) => { const n = Math.round(span(p) / 91.3), z = r.e.findIndex((e) => near(e, p.end)); return { p, n, own: z - n < -1 || z < i || z - n >= i ? null : r.e.map((_, j) => j).slice(z - n + 1, z + 1) }; }).filter(({ p, n, own }) => own && n > 1 && close(p.val / 1e6, own.reduce((t, j) => t + r.v.rev[j], 0), 0.001));
      const kept = (own) => own.filter((j) => !r.est.rev.includes(j)); return totals.length && !totals.some(({ p, own }) => p.all.some((x) => x.val === p.val && kept(own).every((j) => stands(r, j).has(era(x.filed))))); });
    if (mixed.length) { blank.push(...mixed); again(); }      // estimated from a year on one footing and quarters on another
    // a later report may give the sales of a quarter alone without the part that was sold: costs and profits must stand on the same footing
    r.e.forEach((e, i) => { const now = stands(r, i), first = Math.min(...now); if (now.size && told.some((q) => [...(on(q, e)?.eras ?? [])].some(([k, x]) => k < first && x > 0 && off(x / 1e6, r.v.rev[i]) > 0.05))) alone.set(e, [...now].sort((a, b) => b - a)); }); if (alone.size) again();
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

/** Gross profit as filed, or else sales less costs. Some companies put the label on the profit of their segments or on operating income: what it leaves after overheads is then
    far less than they earned. Others file one part of their costs only, and sales less that part is no gross profit. Quarters, years and running totals are judged together. */
function gross(sets) {
  const above = (o, i) => o.rev[i] > 0 && o.gp[i] > o.rev[i] * 1.001;      // more than all sales cannot be right; with costs above sales too, the sales are those of a part only
  const all = sets.flatMap((o) => o.rev.map((r, i) => ({ o, i, r, gp: above(o, i) ? null : o.gp[i], by: r != null && o.cost[i] > 0 && !(above(o, i) && o.cost[i] > r) ? r - o.cost[i] : null, over: o.sga[i], earned: o.oi[i] ?? o.pti[i] ?? (o.ni[i] == null || o.tax[i] == null ? null : o.ni[i] + o.tax[i]) })));
  const filed = all.filter((x) => x.gp != null && x.r > 0), agree = (x) => x.by != null && Math.abs(x.by - x.gp) <= 0.02 * x.r, count = (f) => filed.filter(f).length;
  const bad = (x) => !agree(x) && x.earned != null && (x.over != null ? x.gp - x.over - x.earned < -0.05 * x.r : Math.abs(x.gp - x.earned) <= 0.001 * Math.abs(x.earned)), wrong = count(bad) > count((x) => agree(x) || (x.over != null && x.earned != null && !bad(x)));
  const apart = count((x) => x.by != null && Math.abs(x.by - x.gp) > 0.3 * x.r), partly = !wrong && apart > 2 && apart * 2 > count((x) => x.by != null);
  for (const x of all) x.o.gp[x.i] = (wrong && !agree(x) ? null : x.gp) ?? (partly ? null : x.by);
}

const CONTINUING = ["rev", "cost", "gp", "rd", "sga", "oi", "pti", "tax"];      // lines that leave out what was sold
function read(file, info, { era, drop = [], blank = [], alone = new Map(), hand } = {}) {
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
  // where a report leaves out the company's own profit: the total, with what belongs to outside owners, or what is left for ordinary shareholders, whichever is closer to it in other periods
  const mine = new Map(P("NetIncomeLoss").map((p) => [key(p), p.val])), gap = (t) => { const g = P(t).filter((p) => mine.get(key(p))).map((p) => Math.abs(p.val / mine.get(key(p)) - 1)).sort((a, b) => a - b); return g[g.length >> 1]; };
  const all = gap("ProfitLoss"), profit = ["ProfitLoss", COMMON]; if (all == null || all > (gap(profit[1]) ?? 0.01) + 0.003) profit.reverse();
  const v = flows(reader(chain, (t, e) => on(Q(t), e), (i, order) => (order ? i : i + 4)), (tags) => { const q = quarters(withZeros(tags), era); return arr((e) => on(q, e)?.val ?? null); }, profit);
  const whole = [...new Set(chain.map((e, i) => (yearEnds.find((y) => near(y, e)) && i >= 3 ? e : null)).filter(Boolean))], byYear = flows(reader(whole, (t, e) => on(Y(t), e), (i, order) => (order ? i : i + 1)), (tags) => { const y = yearly(withZeros(tags)); return whole.map((e) => on(y, e)?.val ?? null); }, profit);
  const u = flows(reader([...alone.keys()], (t, e) => { const q = on(Q(t), e), k = alone.get(e).find((k) => q?.eras.has(k)); return k == null ? null : { ...q, val: q.eras.get(k) }; }, () => -1), () => [...alone.keys()].map(() => null), profit), without = [];
  [...alone.keys()].forEach((e, j) => { for (const k of CONTINUING) if (k !== "rev") { v[k][where(e)] = u[k][j]; if (u[k][j] == null && !(k === "gp" && u.cost[j] != null)) without.push([k, where(e)]); } });
  // totals for several quarters fill the ones missing inside them: exactly if one is missing, shared out evenly and marked as an estimate if several are
  const est = {}, totals = [...sums.values()].sort((a, b) => span(a) - span(b)), T = once((t) => new Map(P(t).map((p) => [key(p), p])));
  const byTotal = flows(reader(totals, (t, p) => T(t).get(key(p)), (i, order) => (order ? day(totals[i].end) : totals.findIndex((p) => Math.abs(day(p.start) - day(totals[i].start) - 365) < 9 && Math.abs(day(p.end) - day(totals[i].end) - 365) < 9))), (tags) => { const m = new Map(withZeros(tags).map((p) => [key(p), p.val])); return totals.map((p) => m.get(key(p)) ?? null); }, profit);
  gross([v, byYear, byTotal]);
  // a quarter with nearly the whole year's revenue, or less than none in a year that had some, is usually a mislabelled filing: work it out again from the year
  whole.forEach((e, j) => { const x = byYear.rev[j], i = where(e), nine = totals.findIndex((p) => near(p.end, chain[i - 1]) && Math.round(span(p) / 91.3) === 3); if (!(x > 0)) return;
    for (let k = i - 3; k <= i; k++) if (v.rev[k] > 0.8 * x || v.rev[k] < 0) { const others = [i - 3, i - 2, i - 1, i].filter((q) => q !== k).map((q) => v.rev[q]), sum = k === i && byTotal.rev[nine] != null ? byTotal.rev[nine] : others.every((o) => o != null) ? others[0] + others[1] + others[2] : null;
      if (sum != null && x - sum > 0 && x - sum < 0.8 * x) v.rev[k] = x - sum; } });
  totals.forEach((p, j) => { const b = where(p.end), n = Math.round(span(p) / 91.3), a = b - n + 1; if (b < 0 || a < 0) return;
    for (const k of Object.keys(v)) { const x = byTotal[k][j], idx = Array.from({ length: n }, (_, d) => a + d), empty = idx.filter((i) => v[k][i] == null); if (x == null || !empty.length || (n === 4 && empty.length === 4)) continue;
      const rest = x - idx.reduce((t, i) => t + (v[k][i] ?? 0), 0); if (empty.length < n && !SIGNED.has(k) && !(rest / x > 0)) continue;
      for (const i of empty) v[k][i] = rest / empty.length; if (empty.length > 1) (est[k] ??= []).push(...empty); } });

  for (const k of CONTINUING) { const none = [...blank, ...without.filter(([l]) => l === k).map(([, i]) => i)]; for (const i of none) v[k][i] = null; if (est[k]) { est[k] = est[k].filter((i) => !none.includes(i)); if (!est[k].length) delete est[k]; } }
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
  const per = (tag, unit, put) => { const q = new Map(), y = new Map(); for (const p of periods(rows(tag, unit))) if (p.start) { const x = put(p.val, factor(p.filed)); if (isQuarter(span(p))) q.set(p.end, x); else if (isYear(span(p))) y.set(p.end, x); } if (unit !== "shares") for (const [e, x] of y) if (x && q.get(e) === x) q.delete(e); return { q, y }; };      // a year's figure under its last quarter's dates
  // a front page that counts one class of shares only: time after time far fewer than the average for the quarter before it
  const basic = new Map(rows(DILUTED[3], "shares").filter((r) => r.start && isQuarter(span(r))).map((r) => [r.end, r.val * factor(r.filed)])), part = chain.slice(-3).map((e) => { const c = fronts.filter((r) => day(r.end) >= day(e) && day(r.end) - day(e) < 75).at(-1); return c && (c.val * factor(c.filed)) / on(basic, e); }).filter((x) => x > 0.02 && x < Infinity), oneClass = part.length > 1 && part.every((x) => x < 0.75);
  const so = cover && !oneClass && cover.val > 0 && day(chain.at(-1)) - day(cover.end) < 60 ? [round((cover.val * factor(cover.filed)) / 1e6, 1000), cover.end] : null;
  const S = shareTag ? per(shareTag, "shares", (x, f) => (x * f) / 1e6) : null, E = epsTag ? per(epsTag, "USD/shares", (x, f) => x / f) : null;
  // with a loss there is no diluted count, and some reports then give the plain one only: another label fills the gaps if it counts the same shares elsewhere (with a profit, that divided by earnings per share is closer)
  const others = (tags, used, unit, put) => tags.filter((t) => t !== used && /LimitedPartnership/.test(t) === /LimitedPartnership/.test(used)).map((t) => per(t, unit, put));
  if (S) for (const T of others(DILUTED, shareTag, "shares", (x, f) => (x * f) / 1e6)) { const apart = (a, b) => Math.abs(day(a) - day(b)), side = [...T.q].flatMap(([e, x]) => { const c = [...S.q.keys()].filter((d) => apart(d, e) < 200).sort((a, b) => apart(a, e) - apart(b, e))[0]; return c ? [x / S.q.get(c)] : []; }).sort((a, b) => a - b), r = side[side.length >> 1];
    if (r > 0.8 && r < 1.1) for (const k of ["q", "y"]) for (const [e, x] of T[k]) if (on(S[k], e) == null && !((k === "q" ? v.ni[where(e)] : byYear.ni[whole.findIndex((w) => near(w, e))]) > 0 && E && on(E[k], e) >= 0.2)) S[k].set(e, x); }
  if (S) { // counts filed in thousands or millions instead of units
    const mid = (a) => a.sort((x, y) => x - y)[a.length >> 1], hint = E ? chain.map((e, i) => { const x = on(E.q, e); return Math.abs(x ?? 0) >= 0.05 && v.ni[i] / x > 0 ? v.ni[i] / x : null; }).filter(Boolean) : [], size = so?.[0] ?? (hint.length > 2 ? mid(hint) : mid([...S.q.values()]));
    // the count at that time: on the front page, or in the quarters around it, the newest ones put right first
    const then = (e) => { const i = where(e), c = oneClass ? null : fronts.find((r) => day(r.end) >= day(e) && day(r.end) - day(e) < 100); return [c?.val > 0 ? (c.val * factor(c.filed)) / 1e6 : null, ...[i + 1, i + 2, i - 1].map((k) => done.get(chain[k]))].filter((z) => z > 0); }, done = new Map(), fits = (x, z) => x / z > 0.1 && x / z < 10;
    const grown = [...S.q].filter(([, x]) => x > size / 100).map(([e]) => e).sort()[0];
    for (const [m, per, ni] of [[S.q, E?.q, v.ni], [S.y, E?.y, null]]) for (const [e, x] of [...m].sort((a, b) => (a[0] < b[0] ? 1 : -1))) { const settle = (x) => { m.set(e, x); if (ni) done.set(chain[where(e)], x); }, f = per && [...per.keys()].find((d) => near(d, e)), i = where(e), n = ni ? ni[i] : byYear.ni[whole.findIndex((w) => near(w, e))], made = n / per?.get(f);
      if (e < grown && x < size / 500 && Math.abs(per?.get(f) ?? 0) >= 100 && fits(x, made)) { m.delete(e); per.delete(f); continue; }      // before a listing a parent may have held a few shares: figures per share from then say nothing
      const told = then(e); if ((x / size > 0.01 && x / size < 100) || (x < size && (told.some((z) => fits(x, z)) ? !(made > 0) || fits(x, made) : e < grown && close(x, made, 0.1)))) { settle(x); continue; }      // or many new shares were sold since
      if (x > size && [...done].every(([d, z]) => d <= e || x / z < 10) && ((made > 0 && Math.abs(per?.get(f) ?? 0) >= 0.05 && close(x, made, 0.25)) || told.some((z) => fits(x, z)))) { settle(x); continue; }      // or a merger brought them, and they are still there
      const k = [1e3, 1e6, 1e-3, 1e-6].find((k) => fits(x * k, size) && (!told.length || told.some((z) => fits(x * k, z)))); if (k) settle(x * k); else m.delete(e); }
    for (const m of [S.q, S.y]) for (const [e, x] of m) if (x < 5e-4) m.delete(e); }
  // Companies file no separate fourth quarter. Its share count is what the year's average leaves for it, if that lies between the quarters on either side, or else
  // halfway between them. Its earnings leave out what the quarters on either side both left out (preferred dividends); where they did, where the
  // year leaves less for shareholders than that, or where the count is anyone's guess, the middle of three ways of working it out is used. Checked against
  // 7,660 published fourth quarters: see README.
  const three = (T, i) => { if (i < 3) return null; const q = [3, 2, 1].map((k) => on(T.q, chain[i - k])); return q.some((x) => x == null) ? null : q; };
  const guess = new Set();
  if (S) v.sh = arr((e, i) => { const x = on(S.q, e); if (x != null) return x; const y = on(S.y, e), next = i + 1 < N ? on(S.q, chain[i + 1]) : null, q = three(S, i);
    if (y == null || !q) return y; const rest = 4 * y - q[0] - q[1] - q[2], z = next != null ? (q[2] + next) / 2 : rest, lo = Math.min(q[2], next ?? q[2]), hi = Math.max(q[2], next ?? q[2]), by = next != null ? 1.05 : 1.1;
    if (next != null && (hi / lo > 1.03 ? rest >= lo / 1.02 && rest <= hi * 1.02 : rest >= lo && rest <= hi)) return rest; if (Math.abs(z / y - 1) < 0.2) return z; if (rest >= lo / by && rest <= hi * by) return rest; if (next != null && hi / lo < 1.1) return z; guess.add(i); return y; });
  const GROSS = "GrossInvestmentIncomeOperating", fund = rows(GROSS).some((r) => r.end >= chain[0]);
  if (E) { // a figure per share that cannot be right beside profit (also what is left of it for ordinary shareholders) and share count: another report has the right one, or the minus sign is missing, or the decimal point is misplaced
    const common = [COMMON, "NetIncomeLossAvailableToCommonStockholdersDiluted"], left = (find, e) => common.map((t) => { const x = on(find(t), e)?.val; return find === Q && x && x === on(Y(t), e)?.val ? null : x / 1e6; });
    for (const T of others(EPS.slice(0, -1), epsTag, "USD/shares", (x, f) => x / f)) for (const [m, from, find, of] of [[E.q, T.q, Q, (e) => [v.ni[where(e)], v.sh?.[where(e)]]], [E.y, T.y, Y, (e) => [byYear.ni[whole.findIndex((w) => near(w, e))], S && on(S.y, e)]]])
      for (const [e, x] of from) { const [n, s] = of(e); if (on(m, e) == null && s > 0 && [n, ...left(find, e)].some((n) => n != null && !Number.isNaN(n) && Math.abs(x - n / s) <= Math.max(0.0101, 0.02 * Math.abs(n / s)))) m.set(e, x); }
    const right = (m, e, kind, profits, s) => { const x = m.get(e), own = profits[0], wants = profits.filter((n) => n != null && !Number.isNaN(n) && !(own < 0 && n > 0 && close(-n, own, 0.005))).map((n) => n / s), gap = (z) => Math.min(...wants.map((w) => Math.abs(z - w))), most = Math.max(...wants.map(Math.abs)), fits = (z, tol) => wants.some((w) => Math.abs(z - w) <= Math.max(0.015, tol * Math.abs(w)));
      if (own == null || !(s > 0) || gap(x) < 0.05 || wants.some((w) => Math.abs(x - w) < 0.3 * Math.abs(w))) return;
      const filed = rows(epsTag, "USD/shares").filter((r) => r.start && report(r) && kind(span(r)) && near(r.end, e)).map((r) => ({ x: r.val / factor(r.filed), filed: r.filed })), times = (z) => new Set(filed.filter((r) => close(r.x, z, 0.001)).map((r) => r.filed)).size, other = filed.findLast((r) => fits(r.x, 0.06) && times(r.x) >= times(x));
      if (other) m.set(e, other.x); else if (x > 0 && wants.every((w) => w < 0) && fits(-x, 0.15)) m.set(e, -x); else if (Math.abs(x) > 20 * most + 1) m.delete(e); };
    // an investment company may file its investment income per share, or something else again: what counts is all of its profit, or what is left of it for ordinary shareholders
    const all = (m, e, find, profits, s) => { if (!fund || !(s > 0) || profits[0] == null) return; const x = m.get(e), of = (t) => on(find(t), e)?.val / 1e6 / s, off = (z, a, b) => Math.abs(x - z) > a + b * Math.max(Math.abs(x), Math.abs(z)), wants = profits.filter((n) => n != null && !Number.isNaN(n)).map((n) => n / s), want = wants.at(-1);
      if (wants.every((w) => off(w, 0.02, 0.08)) && !(Math.abs(want) > 4 * of(GROSS)) && (off(want, 0.05, 0.25) || ["NetInvestmentIncome", "InvestmentIncomeOperatingAfterExpenseAndTax"].some((t) => of(t) > 0 && !off(of(t), 0.015, 0.03)))) m.set(e, want); };
    for (const e of [...E.q.keys()]) { const i = where(e); if (i < 0) continue; all(E.q, e, Q, [v.ni[i], ...left(Q, e)], v.sh?.[i]); right(E.q, e, isQuarter, [v.ni[i], ...left(Q, e)], v.sh?.[i]); }
    for (const e of [...E.y.keys()]) { const j = whole.findIndex((w) => near(w, e)), i = where(e), n = byYear.ni[j] ?? on(Y("NetIncomeLoss"), e)?.val / 1e6, four = v.sh?.slice(Math.max(0, i - 3), i + 1) ?? [], s = (S && on(S.y, e)) ?? (four.length === 4 && four.every((s) => s > 0) ? (four[0] + four[1] + four[2] + four[3]) / 4 : null), profits = [Number.isNaN(n) ? null : n, ...left(Y, e)]; all(E.y, e, Y, profits, s); right(E.y, e, isYear, profits, s); } }
  if (E) v.eps = arr((e, i) => { const x = on(E.q, e); if (x != null) return round(x, 1e4); const y = on(E.y, e), q = three(E, i); if (y == null || !q) return null;
    const n = [3, 2, 1].map((k) => v.ni[i - k]), s = [3, 2, 1].map((k) => v.sh?.[i - k]); if (v.ni[i] == null || !(v.sh?.[i] > 0) || [...n, ...s].some((a) => a == null)) return round(y - q[0] - q[1] - q[2], 1e4);
    const sum = n[0] + n[1] + n[2], out = n.map((a, k) => a - q[k] * s[k]), then = i + 1 < N ? on(E.q, chain[i + 1]) : null, after = then == null || v.ni[i + 1] == null || v.sh[i + 1] == null ? null : v.ni[i + 1] - then * v.sh[i + 1];
    const left = after == null ? out.sort((a, b) => a - b)[1] : out[2] * after <= 0 ? 0 : Math.abs(after) < Math.abs(out[2]) ? after : out[2], usual = Math.abs(left) > Math.max(0.004 * Math.abs(sum), 0.006 * Math.max(s[2], v.sh[i], after == null ? 0 : v.sh[i + 1])), base = (v.ni[i] - (usual ? left : 0)) / v.sh[i];
    const all = byYear.ni[whole.findIndex((w) => near(w, e))], sy = on(S.y, e), given = sy == null ? base : (y * sy - q.reduce((t, a, k) => t + a * s[k], 0)) / v.sh[i], mid = [base, y - q[0] - q[1] - q[2], given].sort((c, d) => c - d)[1];
    const same = all != null && Math.abs(all - sum - v.ni[i]) <= 0.01 * Math.max(Math.abs(all), Math.abs(sum + v.ni[i])); return round(usual || guess.has(i) || (same && !fund && mid < base - 0.02 - 0.01 * Math.abs(base)) ? mid : base, 1e4); });
  // some companies file these only by class of share; one can then be worked out from the other
  const infer = (k, f) => { const got = arr((e, i) => (v[k]?.[i] != null || v.ni[i] == null ? null : f(i))); if (got.every((x) => x == null)) return; got.forEach((x, i) => x != null && (est[k] ??= []).push(i)); v[k] = v[k] ? or(v[k], got) : got; };
  infer("sh", (i) => (Math.abs(v.eps?.[i] ?? 0) >= 0.2 && v.ni[i] / v.eps[i] > 0 ? v.ni[i] / v.eps[i] : null)); 
  infer("sh", (i) => { let a = i, b = i; while (a >= 0 && v.sh?.[a] == null) a--; while (b < N && v.sh?.[b] == null) b++; return a >= 0 && b < N && b - a <= 4 ? v.sh[a] + ((v.sh[b] - v.sh[a]) * (i - a)) / (b - a) : null; });
  infer("eps", (i) => (v.sh?.[i] > 0 ? round(v.ni[i] / v.sh[i], 1e4) : null));
  // a loss is no gain per share, unless more than that was left for ordinary shareholders
  v.eps?.forEach((x, i) => { if (x > 0 && v.ni[i] < 0 && v.sh?.[i] > 0 && ![COMMON, "NetIncomeLossAvailableToCommonStockholdersDiluted"].some((t) => on(Q(t), chain[i])?.val > 0)) { v.eps[i] = round(v.ni[i] / v.sh[i], 1e4); (est.eps ??= []).push(i); } });
  if (v.sh) v.sh = v.sh.map((x) => (x == null ? null : round(x, 1000)));

  // ---- how many shares there are, where the front page has no count of all kinds together ----
  let seen = so, unlisted;
  if (!so) {
    const last = chain.at(-1), newest = (t) => rows(t, "shares").filter((r) => !r.start && near(r.end, last)).reduce((a, r) => (a?.filed > r.filed ? a : r), null)?.val / 1e6;
    const back = [1, 2, 3, 4].map((k) => N - k), plain = (i) => on(basic, chain[i]) / 1e6, mean = back.map(plain).find((x) => x > 0) ?? v.sh?.at(-1);      // the average without options, where there is one
    const all = ["CommonStockSharesOutstanding", "SharesOutstanding"].map(newest).find((x) => x >= 0.92 * mean && x < 10 * mean); if (all) seen = [round(all, 1000), last];
    // a large part may belong to owners whose shares aren't listed: they hold them in a company below this one, which reports all of its sales and debt. The average then counts the listed shares only
    const profits = chain.slice(-8).flatMap((e, j, a) => { const mine = v.ni[N - a.length + j], x = ["ProfitLoss", "NetIncomeLoss"].map((t) => on(Q(t), e)?.val / 1e6).find(Number.isFinite); return x * mine > 0 && Math.abs(x) >= Math.abs(mine) ? [1 - mine / x] : []; });
    const [own, whole, rest] = ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest", "MinorityInterest"].map((t) => held(t).at(-1)), equity = whole ?? (own != null && rest != null ? own + rest : null), theirs = Math.max(profits.length ? Math.min(...profits.slice(-2)) : 0, equity > 0 ? (own != null ? 1 - own / equity : (rest ?? 0) / equity) : 0);
    if (theirs >= 0.15) { const full = all >= 1.15 * mean, i = full ? null : back.find((i) => plain(i) > 0 && v.sh?.[i] >= 1.15 * plain(i));      // the diluted average has them too, except in a quarter with a loss
      unlisted = full || i != null ? "in" : "out"; if (i != null) seen = i < N - 1 ? [v.sh[i], chain[i]] : undefined; }
  }
  const told = hand && [round(hand[0] * factor(hand[1]), 1000), ...hand.slice(1)]; if (told && !(seen?.[1] >= told[1] && seen[0] >= 0.8 * told[0])) seen = told;      // far fewer than were counted by hand: one kind only

  // ---- whole fiscal years, kept only where the four quarters do not add up to the figure in the annual report ----
  const y = { eps: {} }; if (E) for (const [e, x] of E.y) if (day(e) >= day(chain[0])) y.eps[nameOf(e)] = round(x, 1e4);
  whole.forEach((e, j) => { const i = where(e); for (const k of Object.keys(byYear)) { const x = byYear[k][j]; if (x == null) continue; const q = v[k].slice(i - 3, i + 1); if (q.some((a) => a == null) || Math.abs(q[0] + q[1] + q[2] + q[3] - x) > 0.0021) (y[k] ??= {})[nameOf(e)] = x; } });

  const gave = (x, shown) => x?.val > 0 && close(x.val / 1e6, shown, 0.001), labels = REVENUE.filter((t) => rows(t).length && (chain.some((e, i) => v.rev[i] > 0 && gave(on(Q(t), e), v.rev[i])) || whole.some((e, j) => byYear.rev[j] > 0 && gave(on(Y(t), e), byYear.rev[j]))));
  for (const k of Object.keys(v)) if (v[k].every((x) => x == null)) delete v[k];
  return { cik: +file.cik, ...info, e: chain, s0, f0, v, y, ...(Object.keys(est).length && { est }), ...(seen && { so: seen }), ...(unlisted && { others: unlisted }), ...(bank && { bank }), labels, running };
}
