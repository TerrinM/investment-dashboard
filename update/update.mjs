// Gathers the figures the dashboard shows. usage:
//   node update/update.mjs                 look for new filings and update site/data
//   node update/update.mjs --from FOLDER   build site/data from SEC files that are already downloaded
import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib"; import { execFile } from "node:child_process"; import { fileURLToPath } from "node:url"; import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { extract } from "./extract.mjs"; import { displayName, searchWords } from "./names.mjs";
const DATA = new URL("../site/data/", import.meta.url), PER_FILE = 90, FIRST = ["MSFT", "AAPL", "NVDA"];
// companies that moved to a new SEC number: new number → old number
const MOVED = { 2115436: 34088, 2012383: 1364742, 1996862: 1144519, 2011641: 1832433, 2013745: 1340122, 1981792: 1498828, 1993004: 73088, 2074176: 1602065, 1999001: 811532, 2152623: 1593538, 2041610: 813828 };

export function joinFacts(older, newer) {
  const out = { ...newer, facts: {} };
  for (const f of [older, newer]) for (const [ns, tags] of Object.entries(f.facts)) for (const [tag, x] of Object.entries(tags)) for (const [u, rows] of Object.entries(x.units)) { const units = (((out.facts[ns] ??= {})[tag] ??= { units: {} }).units); units[u] = [...(units[u] ?? []), ...rows]; }
  return out;
}
/** Some companies report together with a subsidiary, and the SEC then stores the joint report under the subsidiary's number. This brings those reports back, and nothing else from there. */
export function withReports(facts, other, subs) {
  const own = new Set(subs.filings.recent.accessionNumber), only = (x, f) => Object.fromEntries(Object.entries(x).map(([k, y]) => [k, f(y)]));
  return joinFacts({ facts: only(other.facts, (tags) => only(tags, (x) => ({ units: only(x.units, (rows) => rows.filter((r) => own.has(r.accn))) }))) }, facts);
}
/** Which number each report is stored under, from the SEC's summaries of one figure for every company. */
export const filedUnder = (summaries) => new Map(summaries.filter(Boolean).flatMap((s) => s.data.map((r) => [r.accn, r.cik])));
export const recentQuarters = (today) => { const q = +today.slice(0, 4) * 4 + Math.floor((+today.slice(5, 7) - 1) / 3); return [q, q - 1, q - 2].map((x) => `${Math.floor(x / 4)}Q${(x % 4) + 1}`); };
/** A company with at least a year of figures. Trusts that only hold gold or bitcoin are not companies. */
export const usable = (r, subs) => !!r && !["6221", "6770"].includes(subs.sic) && [r.v.ni, r.v.rev].some((a) => (a ?? []).filter((x) => x != null).length >= 4);
/** Market value held by the public, for ordering. Where it is missing or in the wrong unit, sales and equity stand in for it. */
export function bySize(r, value) { const rev = (r.v.rev ?? []).slice(-4).reduce((t, x) => t + (x ?? 0), 0), eq = Math.abs((r.v.eq ?? []).at(-1) ?? 0); return value > 30 * rev && value > 60 * eq ? 8 * rev : value < 0.1 * eq && value < 0.1 * rev ? rev + 1.5 * eq : value; }
export function newestReport(subs) { const f = subs.filings?.recent; const i = f ? f.form.findIndex((x) => x === "10-Q" || x === "10-K") : -1; return i < 0 ? null : { id: f.accessionNumber[i], end: f.reportDate[i], filed: f.filingDate[i] }; }
export function pack(all, per, made) {
  const out = {}, name = (k) => `c${String(k).padStart(2, "0")}.json`;
  for (let k = 0; k * per < all.length; k++) out[name(k)] = JSON.stringify(Object.fromEntries(all.slice(k * per, (k + 1) * per).map(({ words, ...r }) => [r.t, r])));
  out["index.json"] = JSON.stringify({ made, companies: all.map((r, i) => [r.t, r.n, Math.floor(i / per), r.words ?? "", r.cik]) }); return out;
}
export const unpack = (files) => { const { companies } = JSON.parse(files["index.json"]), parts = {}; return companies.map(([t, , k, words]) => ({ ...(parts[k] ??= JSON.parse(files[`c${String(k).padStart(2, "0")}.json`]))[t], words })); };

const inFacts = (facts, id) => ["Assets", "NetIncomeLoss", "ProfitLoss", "StockholdersEquity"].some((t) => Object.values(facts.facts["us-gaap"]?.[t]?.units ?? {}).some((rows) => rows.some((r) => r.accn === id)));
/** The ticker of the common shares. Some companies list a preferred share first (CMS-PB); some have nothing else on an exchange. */
export function mainTicker(tickers) { const t = tickers?.[0] ?? "", base = t.replace(/-(P[A-Z]{0,2}|W[A-Z]*|UN?|RT?)$/, ""); return !t || (base !== t && !tickers.includes(base)) ? null : base.replace("-", "."); }
const TICKERS = { 96021: ["SYY"], 1232582: ["AHT"] };      // Sysco is between two SEC numbers: a new parent company took over in December 2026 and the old one lost its ticker
const SKIP = new Set([1376986, 70502, 823277, 1553079, 7323]);      // only bonds, preferred shares or partnership units on an exchange: TVA, National Rural Utilities, CHS, Empire State Realty OP, Entergy Arkansas
/** One company's record, or null if it should not be listed. */
export function record(facts, subs, older) {
  const names = TICKERS[facts.cik] ?? subs.tickers, t = mainTicker(names); if (!t || SKIP.has(facts.cik)) return null;
  const r = extract(older ? joinFacts(older, facts) : facts); if (!usable(r, subs)) return null;
  const last = newestReport(subs); return { t, n: displayName(subs.name, names[0]), ...r, cik: r.cik || +subs.cik, ...(last && inFacts(facts, last.id) && { r: [last.id, last.filed] }), words: searchWords(names[0], names) };
}

const read = (f) => { const b = fs.readFileSync(f); return JSON.parse(b[0] === 0x1f && b[1] === 0x8b ? zlib.gunzipSync(b) : b); };
async function save(all, made) {
  const files = pack(all, PER_FILE, made); files["start.json"] = JSON.stringify({ made, companies: Object.fromEntries(FIRST.map((t) => all.find((r) => r.t === t)).filter(Boolean).map(({ words, ...r }) => [r.t, r])) });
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
async function get(url) {      // the SEC allows ten requests a second; this stays under eight
  for (let k = 0; k < 4; k++) { const at = Math.max(Date.now(), next); next = at + 130; await wait(at - Date.now());
    const text = await new Promise((ok) => execFile("curl", ["-sSf", "--compressed", "--max-time", "60", "-A", "financial-dashboard/1.0", url], { maxBuffer: 1 << 28 }, (e, out) => ok(e ? null : out))); if (text) try { return JSON.parse(text); } catch {} await wait(1500 * (k + 1)); }
  return null;
}
/** Whether figures a company already had would be lost: a sign that the SEC's file is incomplete. Of 2,229 updates played again, two lost more than two quarters: one company had changed the months of its year, the other had only just begun to file quarterly reports. */
export function poorer(was, now) {
  const from = now.e.length < was.e.length ? "" : now.e[0], lost = (k) => was.e.filter((e, i) => e >= from && was.v[k]?.[i] != null && now.v[k]?.[now.e.indexOf(e)] == null).length; return now.e.at(-1) < was.e.at(-1) || lost("rev") > 2 || lost("ni") > 2;
}
const QUIET = 24, WEEK = 7 * 864e5;      // this many companies in a row without an answer: the SEC is not talking to us now
/** Looks for reports that are not in yet. ask(url) gives the SEC's answer, or null. Gives back all companies, and the tickers that changed, got no answer, or are held back because old figures would be lost. */
export async function newFilings(was, { only, ask = get, today = new Date().toISOString().slice(0, 10) } = {}) {
  const all = [...was], queue = all.map((r, i) => i).filter((i) => !only || only.includes(all[i].t)), changed = [], failed = [], held = [], at10 = (c) => String(c).padStart(10, "0"), factsOf = (c) => ask(`https://data.sec.gov/api/xbrl/companyfacts/CIK${at10(c)}.json`); let misses = 0;
  const under = filedUnder(await Promise.all(recentQuarters(today).flatMap((q) => [`Assets/USD/CY${q}I`, `NetIncomeLoss/USD/CY${q}`]).map((x) => ask(`https://data.sec.gov/api/xbrl/frames/us-gaap/${x}.json`))));
  const work = async () => { for (let i; misses < QUIET && (i = queue.shift()) != null; ) { const old = all[i], subs = await ask(`https://data.sec.gov/submissions/CIK${at10(old.cik)}.json`), last = subs && newestReport(subs); misses = subs ? 0 : misses + 1; if (!subs) { failed.push(old.t); continue; } if (!last || last.id === old.r?.[0]) continue;
    let facts = await factsOf(old.cik); if (!facts) { failed.push(old.t); continue; }
    const at = under.get(last.id), co = [...new Set([...(old.co ?? []), ...(at && at !== old.cik ? [at] : [])])]; for (const c of co) { const other = await factsOf(c); if (other) facts = withReports(facts, other, subs); }
    if (!inFacts(facts, last.id)) continue;      // filed, but the SEC has not read the figures in yet: try again next time
    const r = record(facts, subs, MOVED[old.cik] && (await factsOf(MOVED[old.cik]))); if (!r) continue; if (poorer(old, r) && Date.parse(today) - Date.parse(last.filed) < WEEK) { held.push(old.t); continue; }
    all[i] = { ...r, t: old.t, n: old.n, words: old.words, ...(co.length && { co }) }; changed.push(old.t); } };
  await Promise.all(Array.from({ length: 8 }, work)); return { all, changed, failed, held, silent: misses >= QUIET };
}

if (isMainThread && process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; }, today = new Date().toISOString().slice(0, 16) + "Z";
  if (arg("--from")) { const all = await fromFolder(arg("--from")), files = await save(all, today); console.log(all.length, "companies,", Object.keys(files).length, "files,", (Object.values(files).reduce((t, x) => t + x.length, 0) / 1e6).toFixed(1), "MB"); }
  else {
    const files = Object.fromEntries(fs.readdirSync(DATA).map((f) => [f, fs.readFileSync(new URL(f, DATA), "utf8")])), { all, changed, failed, held, silent } = await newFilings(unpack(files), { only: arg("--only")?.split(",") });
    if (silent || failed.length > all.length / 4) { console.error("The SEC did not answer for", failed.length, "companies; nothing was changed."); process.exit(1); }
    await save(all, arg("--only") ? read(new URL("index.json", DATA)).made : today); console.log("New reports:", changed.join(", ") || "none", ...(held.length ? ["\nHeld back, old figures would be lost:", held.join(", ")] : []), ...(failed.length ? ["\nNo answer for:", failed.join(", ")] : []));
  }
}
