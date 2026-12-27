// Gathers the figures the dashboard shows. usage:
//   node update/update.mjs                 look for new reports and update site/data; on Sundays also for new companies
//   node update/update.mjs --new           look for new companies on any day
//   node update/update.mjs --only A,B      look at a few companies only
//   node update/update.mjs --from FOLDER   build site/data from SEC files that are already downloaded
import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib"; import { execFile } from "node:child_process"; import { fileURLToPath } from "node:url"; import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { extract } from "./extract.mjs"; import { displayName, searchWords, formerNames } from "./names.mjs";
const DATA = new URL("../site/data/", import.meta.url), PER_FILE = 90, FIRST = ["MSFT", "AAPL", "NVDA"];
// companies that moved to a new SEC number: new number → old number
const MOVED = { 2115436: 34088, 2012383: 1364742, 1996862: 1144519, 2011641: 1832433, 2013745: 1340122, 1981792: 1498828, 1993004: 73088, 2074176: 1602065, 1999001: 811532, 2152623: 1593538, 2041610: 813828 };

export function joinFacts(older, newer) {
  const out = { ...newer, facts: {} };
  for (const f of [older, newer]) for (const [ns, tags] of Object.entries(f.facts)) for (const [tag, x] of Object.entries(tags)) for (const [u, rows] of Object.entries(x.units)) { const units = (((out.facts[ns] ??= {})[tag] ??= { units: {} }).units); units[u] = [...(units[u] ?? []), ...rows]; }
  return out;
}
/** The reports a company filed under the SEC number it had before. The old number may live on as a subsidiary: what it reports once the new number has begun to doesn't count. */
function history(older, newer) {
  const first = Object.values(newer.facts).flatMap(Object.values).flatMap((x) => Object.values(x.units)).flat().reduce((a, r) => (/^10-[KQ]/.test(r.form) && r.filed < a ? r.filed : a), "9999");
  return { ...older, facts: rowsOnly(older, (r) => r.filed < first) };
}
const only = (x, f) => Object.fromEntries(Object.entries(x).map(([k, y]) => [k, f(y)])), rowsOnly = (file, keep) => only(file.facts, (tags) => only(tags, (x) => ({ units: only(x.units, (rows) => rows.filter(keep)) })));
/** Some companies report together with a subsidiary, and the SEC then stores the joint report under the subsidiary's number. This brings those reports back, and nothing else from there. */
export function withReports(facts, other, subs) {
  const own = new Set(subs.filings.recent.accessionNumber); return joinFacts({ facts: rowsOnly(other, (r) => own.has(r.accn)) }, facts);
}
/** Which number each report is stored under, from the SEC's summaries of one figure for every company. */
export const filedUnder = (summaries) => new Map(summaries.filter(Boolean).flatMap((s) => s.data.map((r) => [r.accn, r.cik])));
export const recentQuarters = (today) => { const q = +today.slice(0, 4) * 4 + Math.floor((+today.slice(5, 7) - 1) / 3); return [q, q - 1, q - 2].map((x) => `${Math.floor(x / 4)}Q${(x % 4) + 1}`); };
/** A company with at least a year of figures. Trusts that only hold gold or bitcoin are not companies. */
export const usable = (r, subs) => !!r && !["6221", "6770"].includes(subs.sic) && [r.v.ni, r.v.rev].some((a) => (a ?? []).filter((x) => x != null).length >= 4);
/** Market value held by the public, for ordering. Where it is missing or in the wrong unit, sales and equity stand in for it. */
export function bySize(r, value) { const rev = (r.v.rev ?? []).slice(-4).reduce((t, x) => t + (x ?? 0), 0), eq = Math.abs((r.v.eq ?? []).at(-1) ?? 0); return value > 30 * rev && value > 60 * eq ? 8 * rev : value < 0.1 * eq && value < 0.1 * rev ? rev + 1.5 * eq : value; }
export function newestReport(subs) { const f = subs.filings?.recent; const i = f ? f.form.findIndex((x) => x === "10-Q" || x === "10-K") : -1; return i < 0 ? null : { id: f.accessionNumber[i], end: f.reportDate[i], filed: f.filingDate[i] }; }
/** What a company told the SEC as it happened (form 8-K, corrections aside), newest first; null without its list of filings. on: the day it happened. items: what it was about, by the SEC's numbers. */
export function events(subs) { const f = subs?.filings?.recent; return f ? f.form.flatMap((x, i) => (/^8-K(?!.*A$)/.test(x) ? [{ filed: f.filingDate[i], on: f.reportDate[i] || f.filingDate[i], items: f.items?.[i] ?? "" }] : [])) : null; }
/** The large purchase, sale or division (item 2.01) a company told the SEC about since its last quarter ended: [the day, and 1 if new shares may have paid for it]. The signs of that: shares given out with it (item 3.02),
 *  or registered for a merger since the purchase before (form S-4). */
function dealt(subs, r) {
  const all = events(subs)?.filter((x) => /2\.01/.test(x.items)) ?? [], end = r.e.at(-1), told = all[0]?.filed; if (!(told > end)) return null; const f = subs.filings.recent, counted = r.so?.[1] ?? end, before = all.find((x) => x.on <= counted)?.filed ?? "";
  return all.some((x) => x.on > counted && /3\.02/.test(x.items)) || f.form.some((x, i) => /^[SF]-4/.test(x) && f.filingDate[i] > before && f.filingDate[i] <= told && days(f.filingDate[i], told) <= 450) ? [told, 1] : [told];
}
const withDeal = (r, subs) => { const { deal: was, ...rest } = r, deal = dealt(subs, r); return String(deal ?? "") === String(was ?? "") ? r : deal ? { ...rest, deal } : rest; };
/** Whether a company was bought and no longer trades: it told the SEC that its shares leave the exchange and that someone else is in control (items 3.01 and 5.01), or it ended their registration (form 15-12), and there has been
 *  no share price since. market: the file of share prices. A company that still reports more than ten days later is there. */
function bought(subs, t, market) {
  const f = subs.filings.recent, on = f.filingDate[f.form.findIndex((x, i) => /^15-12/.test(x) || (/^8-K/.test(x) && /3\.01.*5\.01/.test(f.items?.[i])))], p = market?.prices[t], last = Array.isArray(p) ? p[1] : p ? market.day : "";
  return !!on && days(on, newestReport(subs).filed) <= 10 && days(on, market?.day) >= 5 && last <= on;
}
/** The data files. A company stays in the file it was in (k); a new one takes the first free place. */
export function pack(all, per, made) {
  const out = {}, parts = [], full = new Map(), count = (k) => full.set(k, (full.get(k) ?? 0) + 1), name = (k) => `c${String(k).padStart(2, "0")}.json`; let free = 0; for (const r of all) if (r.k != null) count(r.k);
  const at = all.map((r) => { if (r.k != null) return r.k; while ((full.get(free) ?? 0) >= per) free++; count(free); return free; }); all.forEach((r, i) => ((parts[at[i]] ??= {})[r.t] = bare(r))); parts.forEach((p, k) => (out[name(k)] = JSON.stringify(p)));
  out["index.json"] = JSON.stringify({ made, companies: all.map((r, i) => [r.t, r.n, at[i], r.words ?? "", r.cik]) }); return out;
}
const bare = ({ words, k, ...r }) => r;
export const unpack = (files) => { const { companies } = JSON.parse(files["index.json"]), parts = {}; return companies.map(([t, , k, words]) => ({ ...(parts[k] ??= JSON.parse(files[`c${String(k).padStart(2, "0")}.json`]))[t], words, k })); };

const inFacts = (facts, id) => ["Assets", "NetIncomeLoss", "ProfitLoss", "StockholdersEquity"].some((t) => Object.values(facts.facts["us-gaap"]?.[t]?.units ?? {}).some((rows) => rows.some((r) => r.accn === id)));
/** The ticker of the common shares. Some companies list a preferred share first (CMS-PB); some have nothing else on an exchange. */
export function mainTicker(tickers) { const t = tickers?.[0] ?? "", base = t.replace(/-(P[A-Z]{0,2}|W[A-Z]*|UN?|RT?)$/, ""); return !t || (base !== t && !tickers.includes(base)) ? null : base.replace("-", "."); }
const TICKERS = { 96021: ["SYY"], 1232582: ["AHT"] };      // Sysco is between two SEC numbers: a new parent company took over in December 2026 and the old one lost its ticker
const SKIP = new Set([1376986, 70502, 823277, 1553079, 7323]);      // only bonds, preferred shares or partnership units on an exchange: TVA, National Rural Utilities, CHS, Empire State Realty OP, Entergy Arkansas
function now() { return new Date().toISOString().slice(0, 10); }
function days(from, to) { return (Date.parse(to) - Date.parse(from)) / 864e5; }
/** One company's record, or null if it should not be listed. */
export function record(facts, subs, older, today = now()) {
  const names = TICKERS[facts.cik] ?? subs.tickers, t = mainTicker(names); if (!t || SKIP.has(facts.cik)) return null;
  const r = extract(older ? joinFacts(history(older, facts), facts) : facts); if (!usable(r, subs)) return null;
  const last = newestReport(subs), n = displayName(subs.name, names[0]); return withDeal({ t, n, ...r, cik: r.cik || +subs.cik, ...(last && inFacts(facts, last.id) && { r: [last.id, last.filed] }), words: withFormer(searchWords(names[0], names), n, subs, today) }, subs);
}
const withFormer = (words, n, subs, today) => [words, ...formerNames(subs, `${n} ${words}`, today)].filter(Boolean).join(" ");

/** Shares in millions, used until a report gives a newer count: [how many, the day, and 1 if a part of them had to be worked out]. */
const COUNTS = {
  // several kinds of shares, for which the SEC's files give no total. Counted in the kind that is listed, from the cover or the text of their reports
  1067983: [2128.35, "2026-09-30"], 1403161: [1867, "2026-09-30"], 47111: [200.926, "2026-07-27"], 16918: [172.198, "2026-04-17"], 1937926: [1597.878, "2026-11-05"], 96223: [189.1, "2026-08-31"], 317540: [66.564, "2026-07-24"], 922621: [52.29, "2026-10-23"], 1319161: [521.616, "2026-05-04"], 1703056: [730.559, "2026-07-23"],      // Berkshire Hathaway, Visa, Hershey, Constellation Brands, Brookfield Asset Management, Jefferies, Coca-Cola Consolidated, Erie Indemnity, Warner Music, ADT
  // large purchases and reorganizations since the last report: its count and the new shares, from the news of the day
  55785: [613.7, "2026-11-02"], 96021: [583.8, "2026-12-16"], 1451505: [2174.9, "2026-12-01"], 1130464: [136.8, "2026-11-16"],      // Kimberly-Clark: 332.614 + 281.1 for Kenvue. Sysco: 492.271 + 91.5 for Jetro. Transocean: 1,116.922 + 1,058 for Valaris. Bright Horizon Energy: 76.525 + 0.98 for each of NorthWestern's 61.524
  1819994: [674.5, "2026-12-17"], 1824502: [941.7, "2026-12-02"], 1376139: [122.7, "2026-12-15"], 2041610: [5040, "2026-11-11"],      // Rocket Lab: 632.021 + 0.4 for each of Iridium's 106.158. Archer: 786.4 + 155.3 for Boeing's Wisk. CVR Energy: all after two refineries. Skydance: the cover of its report, after Warner Bros. Discovery
  1754301: [567.1, "2026-11-06", 1], 1625297: [207.6, "2026-11-02", 1], 1750: [46, "2026-12-22", 1], 1717115: [194.3, "2026-12-01", 1], 1824920: [468.6, "2026-12-22", 1],      // Fox: 421 on average + 0.9799 for each of Roku's 149.1. Supernus: Indivior's 118.035 + 1.5401 for each of the old Supernus's 58.164 of June. AAR: 40.194 + $780 million worth for MRO. Tempus: 181.3 + $900 million worth for Personalis. IonQ: 432.463 + $1.15 billion worth for Elisity + 3.45
  1603923: [72.47, "2026-11-13"], 1173420: [438.816, "2026-12-01"], 2029118: [63.422, "2026-12-01"], 1825088: [90.6, "2026-10-20", 1],      // no new shares: Weatherford and NovaGold only have a new parent company, Infinity Natural Resources has made its two kinds of shares one, Dream Finders paid for Beazer in cash
};
/** Foreign companies whose listed share is a certificate for several of the ordinary shares their reports count: BeOne, Zai Lab, Amarin. */
const ADS = { 1651308: 13, 1704292: 10, 897448: 20 };
export const counted = (r) => { const c = COUNTS[r.cik], ads = ADS[r.cik], so = c && !(r.so?.[1] >= c[1]) ? c : r.so; return so === r.so && ads === r.ads ? r : { ...r, ...(so && { so }), ...(ads && { ads }) }; };

const read = (f) => { const b = fs.readFileSync(f); return JSON.parse(b[0] === 0x1f && b[1] === 0x8b ? zlib.gunzipSync(b) : b); };
async function save(list, made) {
  const all = list.map(counted), files = pack(all, PER_FILE, made); files["start.json"] = JSON.stringify({ made, companies: Object.fromEntries(FIRST.map((t) => all.find((r) => r.t === t)).filter(Boolean).map((r) => [r.t, bare(r)])) });
  fs.mkdirSync(DATA, { recursive: true }); for (const f of fs.readdirSync(DATA)) if (/^(c\d+|index|start)\.json$/.test(f) && !files[f]) fs.rmSync(new URL(f, DATA));
  for (const [f, text] of Object.entries(files)) fs.writeFileSync(new URL(f, DATA), text); return files;
}
async function fromFolder(dir) {
  const pick = read(path.join(dir, "pick.json")), old = new Set(Object.values(MOVED).map(String)), ids = fs.readdirSync(path.join(dir, "facts")).map((f) => f.match(/^(\d+)\.json\.gz$/)?.[1]).filter((c) => c && !old.has(c)), W = 4, joint = fs.existsSync(path.join(dir, "joint.json")) ? Object.fromEntries(Object.values(read(path.join(dir, "joint.json")))) : {};
  const parts = await Promise.all(Array.from({ length: W }, (_, k) => new Promise((ok, no) => new Worker(fileURLToPath(import.meta.url), { workerData: { dir, joint, ids: ids.filter((_, i) => i % W === k) } }).on("message", ok).on("error", no))));
  const moved = Object.fromEntries(Object.entries(MOVED)), all = parts.flat().map((r) => ({ r, size: bySize(r, (pick.float[r.cik] ?? pick.float[moved[r.cik]] ?? 0) / 1e6) })).sort((a, b) => b.size - a.size).map((x) => x.r), seen = new Set();
  return all.filter((r) => !seen.has(r.t) && seen.add(r.t));
}
if (!isMainThread) { const out = []; for (const c of workerData.ids) try { const f = (k, n) => path.join(workerData.dir, k, n + ".json.gz"), old = MOVED[c] && [f("old", MOVED[c]), f("facts", MOVED[c])].find((x) => fs.existsSync(x)), subs = read(f("subs", c)), co = workerData.joint[c] ?? [], r = record(co.reduce((all, k) => withReports(all, read(f("joint", k)), subs), read(f("facts", c))), subs, old && read(old)); if (r) out.push({ ...r, ...(co.length && { co }) }); } catch (e) { console.error(c, e.message); } parentPort.postMessage(out); }

// ---- new filings ----
let next = 0; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export async function get(url) {      // the SEC allows ten requests a second; this stays under eight
  for (let k = 0; k < 4; k++) { const at = Math.max(Date.now(), next); next = at + 130; await wait(at - Date.now());
    const text = await new Promise((ok) => execFile("curl", ["-sSf", "--compressed", "--max-time", "60", "-A", "financial-dashboard/1.0", url], { maxBuffer: 1 << 28 }, (e, out) => ok(e ? null : out))); if (text) try { return JSON.parse(text); } catch {} await wait(1500 * (k + 1)); }
  return null;
}
/** Whether figures a company already had would be lost: a sign that the SEC's file is incomplete. Of 2,229 updates played again, two lost more than two quarters: one company had changed the months of its year, the other had only just begun to file quarterly reports. */
export function poorer(was, now) {
  const from = now.e.length < was.e.length ? "" : now.e[0], lost = (k) => was.e.filter((e, i) => e >= from && was.v[k]?.[i] != null && now.v[k]?.[now.e.indexOf(e)] == null).length; return now.e.at(-1) < was.e.at(-1) || lost("rev") > 2 || lost("ni") > 2;
}
const QUIET = 24;      // this many companies in a row without an answer: the SEC is not talking to us now
export const subsOf = (ask, c) => ask(`https://data.sec.gov/submissions/CIK${at10(c)}.json`);
const at10 = (c) => String(c).padStart(10, "0"), factsOf = (ask, c) => ask(`https://data.sec.gov/api/xbrl/companyfacts/CIK${at10(c)}.json`), summary = (ask, x) => ask(`https://data.sec.gov/api/xbrl/frames/us-gaap/${x}.json`);
const eight = (work) => Promise.all(Array.from({ length: 8 }, work));

/** The file of share prices once a company goes by another ticker. */
function follow(market, from, to) { const out = { ...market }; for (const k of ["prices", "splits", "watch"]) if (market[k]?.[from] !== undefined) { const { [from]: x, ...rest } = market[k]; out[k] = { ...rest, [to]: x }; } return out; }
/** Looks for reports that are not in yet. ask(url) gives the SEC's answer, or null. Gives back all companies, and the tickers that
 *  changed, got no answer, are held back because old figures would be lost, or are gone from the exchanges. market: the file of share prices, in which companies keep theirs under a new ticker. */
export async function newFilings(was, { only, ask = get, today = now(), market } = {}) {
  const all = [...was], queue = all.map((r, i) => i).filter((i) => !only || only.includes(all[i].t)), taken = new Set(all.map((r) => r.t)), changed = [], failed = [], held = [], dropped = [], renamed = []; let misses = 0;
  const under = filedUnder(await Promise.all(recentQuarters(today).flatMap((q) => [`Assets/USD/CY${q}I`, `NetIncomeLoss/USD/CY${q}`]).map((x) => summary(ask, x))));
  await eight(async () => { for (let i; misses < QUIET && (i = queue.shift()) != null; ) { let old = all[i]; const subs = await subsOf(ask, old.cik), last = subs && newestReport(subs); misses = subs ? 0 : misses + 1; if (!subs) { failed.push(old.t); continue; } if (!last) continue;
    const names = TICKERS[old.cik] ?? subs.tickers ?? [], age = days(last.filed, today); if (age > 400 || (!names.length && age > 130) || bought(subs, old.t, market)) { dropped.push(old.t); all[i] = null; continue; }
    if (names.length) {
      const t = names.includes(old.t.replace(".", "-")) ? old.t : mainTicker(names), n = displayName(subs.name, names[0]);
      if (t && t !== old.t && !taken.has(t)) { renamed.push(`${old.t} → ${t}`); taken.add(t); if (market) market = follow(market, old.t, t); old = { ...old, t, n, words: [old.words, old.t.toLowerCase()].filter(Boolean).join(" ") }; } else if (t === old.t && n !== old.n) { renamed.push(`${old.n} → ${n}`); old = { ...old, n }; } all[i] = old;
    }
    const words = withFormer(old.words, old.n, subs, today); if (words !== old.words) old = { ...old, words }; all[i] = old = withDeal(old, subs);
    if (last.id === old.r?.[0]) continue; let facts = await factsOf(ask, old.cik); if (!facts) { failed.push(old.t); continue; }
    const at = under.get(last.id), co = [...new Set([...(old.co ?? []), ...(at && at !== old.cik ? [at] : [])])]; for (const c of co) { const other = await factsOf(ask, c); if (other) facts = withReports(facts, other, subs); }
    if (!inFacts(facts, last.id)) continue;      // filed, but the SEC has not read the figures in yet: try again next time
    const from = MOVED[old.cik] ?? old.from, r = record(facts, subs, from && (await factsOf(ask, from))); if (!r) continue; if (poorer(old, r) && age < 7) { held.push(old.t); continue; }
    all[i] = { ...r, t: old.t, n: old.n, words: old.words, k: old.k, ...(old.from && { from: old.from }), ...(co.length && { co }) }; changed.push(old.t); } });
  return { all: all.filter(Boolean), changed, failed, held, dropped, renamed, market, silent: misses >= QUIET };
}

const LEAST = 25e7, BIG = 350, EXCHANGES = ["Nasdaq", "NYSE", "CBOE", "TXSE"];      // $250 million in assets; $350 million in a year's sales and one and a half times equity: 19 in 20 companies on the first list are larger
/** Looks for companies that are not on the list: new on an exchange, or on the list under an SEC number they have left. filers: everyone's total assets, from the SEC's summaries. */
export async function newcomers(was, { filers, ask = get, today = now(), market }) {
  const all = [...was], known = new Set([...all.flatMap((r) => [r.cik, r.from]), ...Object.values(MOVED)]), at = new Map(all.map((r, i) => [r.t, i])), queue = [...new Set(filers.filter((x) => x.val >= LEAST && !known.has(x.cik)).map((x) => x.cik))], added = [], moved = []; let misses = 0;
  await eight(async () => { for (let c; misses < QUIET && (c = queue.shift()) != null; ) { const subs = await subsOf(ask, c), last = subs && newestReport(subs), t = subs && mainTicker(TICKERS[c] ?? subs.tickers); misses = subs ? 0 : misses + 1; if (!t || !last || days(last.filed, today) > 200 || !subs.exchanges?.some((x) => EXCHANGES.includes(x)) || bought(subs, t, market)) continue;
    const i = at.get(t), old = all[i]; if (old && last.filed <= (old.r?.[1] ?? "")) continue; const facts = await factsOf(ask, c), r = facts && record(facts, subs, old && (await factsOf(ask, old.cik))); if (!r) continue;
    if (old) { all[i] = { ...r, words: old.words, k: old.k, from: old.cik }; moved.push(t); } else if ((r.v.rev ?? []).slice(-4).reduce((sum, x) => sum + (x ?? 0), 0) + 1.5 * Math.abs(r.v.eq?.at(-1) ?? 0) >= BIG) { at.set(t, all.push(r) - 1); added.push(t); } } });
  return { all, added, moved };
}

if (isMainThread && process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; }, today = new Date().toISOString().slice(0, 16) + "Z";
  if (arg("--from")) { const all = await fromFolder(arg("--from")); if (!all.length) { console.error("No figures found there; nothing was changed."); process.exit(1); } const files = await save(all, today); console.log(all.length, "companies,", Object.keys(files).length, "files,", (Object.values(files).reduce((t, x) => t + x.length, 0) / 1e6).toFixed(1), "MB"); }
  else {
    const files = Object.fromEntries(fs.readdirSync(DATA).map((f) => [f, fs.readFileSync(new URL(f, DATA), "utf8")])), market = files["prices.json"] && JSON.parse(files["prices.json"]), found = await newFilings(unpack(files), { only: arg("--only")?.split(","), market }), { failed, silent } = found; let { all } = found;
    if (silent || failed.length > all.length / 4) { console.error("The SEC did not answer for", failed.length, "companies; nothing was changed."); process.exit(1); }
    if (process.argv.includes("--new") || (!arg("--only") && new Date().getUTCDay() === 0)) { const filers = (await Promise.all(recentQuarters(today).map((q) => summary(get, `Assets/USD/CY${q}I`)))).filter(Boolean).flatMap((x) => x.data), more = await newcomers(all, { filers, market: found.market }); all = more.all; Object.assign(found, { added: more.added, moved: more.moved }); }
    await save(all, arg("--only") ? read(new URL("index.json", DATA)).made : today); if (found.market !== market) fs.writeFileSync(new URL("prices.json", DATA), JSON.stringify(found.market)); console.log(`${all.length} companies.`);
    for (const [name, k] of [["New reports", "changed"], ["New on the list", "added"], ["Moved to a new SEC number", "moved"], ["New ticker or name", "renamed"], ["Gone from the exchanges", "dropped"], ["Held back, because old figures would be lost", "held"], ["No answer for", "failed"]]) if (found[k]?.length || k === "changed") console.log(`${name}: ${found[k].join(", ") || "none"}.`);
  }
}
