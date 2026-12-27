// Brings in share prices. IEX, a U.S. stock exchange, gives away everything it sent out on a trading day the morning after, as one file
// of 4 to 10 GB. This reads the file as it comes in, keeps each company's last trade, and stores nothing else.
// usage: node update/prices.mjs
import fs from "node:fs"; import zlib from "node:zlib"; import { spawn } from "node:child_process"; import { pipeline } from "node:stream/promises"; import { fileURLToPath } from "node:url"; import { events, get, subsOf } from "./update.mjs";
const LIST = "https://marketdata.iex.io/equities/pcaps/index.html";

/** The trading days on IEX's list, newest first. */
export const daysOn = (html) => [...new Map([...html.matchAll(/href="([^"]*?(\d{4})(\d\d)(\d\d)_IEXTP1_TOPS1\.6\.pcap\.gz)"/g)].map((m) => [`${m[2]}-${m[3]}-${m[4]}`, new URL(m[1], LIST).href]))].map(([day, url]) => ({ day, url })).sort((a, b) => (a.day < b.day ? 1 : -1));

const TRADE = 0x54, CANCELLED = 0x42, EXTENDED = 0x40;
/** Reads such a file piece by piece: network packets, each with some of IEX's messages in it. Gives back each share's first and last trade in regular hours. */
export function reader() {
  const shares = new Map(); let rest = Buffer.alloc(0), kind = 0, time = 0, trades = 0;
  const long = (b, p) => b.readUInt32LE(p) + b.readUInt32LE(p + 4) * 2 ** 32, name = (b, m) => b.latin1Slice(m + 10, m + 18).trimEnd();
  function message(b, m, type) {
    const s = name(b, m), x = shares.get(s), id = long(b, m + 30); if (type === CANCELLED) { if (x?.id === id) { if (x.before) shares.set(s, x.before); else shares.delete(s); } return; }
    if (b[m + 1] & EXTENDED) return; if (x) x.before = null; const price = long(b, m + 22) / 1e4; shares.set(s, { price, id, before: x, first: x ? x.first : price }); time = long(b, m + 2); trades++;
  }
  function packet(b, p, end) {
    let q = p + 12; if (b[q] === 0x81 && b[q + 1] === 0) q += 4; if (b[q] !== 8 || b[q + 1] !== 0 || b[q + 11] !== 17) return;      // only Internet packets (IPv4) of the kind IEX uses (UDP)
    const head = q + 10 + (b[q + 2] & 15) * 4; let m = head + 40; if (m > end) return;
    for (let left = b[head + 14] | (b[head + 15] << 8); left > 0 && m + 2 < end; left--) { const size = b[m] | (b[m + 1] << 8), type = b[m + 2]; m += 2; if ((type === TRADE || type === CANCELLED) && m + size <= end) message(b, m, type); m += size; }
  }
  return {
    feed(piece) {
      const b = rest.length ? Buffer.concat([rest, piece]) : piece, n = b.length; let p = 0; const until = (size) => { if (size < 12 || size > 1e6) throw new Error("This is not a record of a trading day."); return p + size; };
      if (!kind) { if (n < 24) return void (rest = b); const mark = b.readUInt32LE(0); if (mark === 0xa1b2c3d4 || mark === 0xa1b23c4d) { kind = 1; p = 24; } else if (mark === 0x0a0d0d0a && b.readUInt32LE(8) === 0x1a2b3c4d) kind = 2; else until(0); }
      if (kind === 1) while (p + 16 <= n) { const end = until(16 + b.readUInt32LE(p + 8)); if (end > n) break; packet(b, p + 16, end); p = end; }
      else while (p + 12 <= n) { const end = until(b.readUInt32LE(p + 4)); if (end > n) break; if (b.readUInt32LE(p) === 6) packet(b, p + 28, Math.min(end, p + 28 + b.readUInt32LE(p + 20))); p = end; }
      rest = b.subarray(p);
    },
    done() { if (!kind || rest.length) throw new Error("The record breaks off."); const of = (k) => new Map([...shares].map(([s, x]) => [s, x[k]])); return { last: of("price"), first: of("first"), trades, day: new Date(time / 1e6).toISOString().slice(0, 10) }; },
  };
}

const apart = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
/** The prices to keep after a day: { day, prices: { TICKER: price, or [price, its day] when that is another day }, and what was there }. */
export function fill(was, { day, last }, tickers) {
  const prices = {}; for (const t of tickers) { const x = was?.prices[t], [had, on] = x == null ? [] : [x].flat().concat(was.day); if (last.has(t)) prices[t] = last.get(t); else if (had && apart(on, day) <= 30) prices[t] = [had, on]; } return { ...was, day, prices };
}

// ---- share splits. The last report still has the old number of shares, so the market value would come out wrong ----
/** Prices far from the last one before when the day began: [ticker, how many times lower][]. */
export const jumps = (was, { day, first }, tickers) => tickers.flatMap((t) => { const x = was?.prices[t], [had, on] = x == null ? [] : [x].flat().concat(was.day), r = had / first.get(t); return on < day && (r > 1.4 || r < 1 / 1.4) ? [[t, r]] : []; });
const ROUND = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 75, 80, 100, 150, 200, 250, 500], round = (x, also = []) => [...ROUND, ...also].find((n) => Math.abs(x / n - 1) < 0.05);
/** What a jump to a price r times lower means, going by what the company told the SEC around that day: { filed, items }[]. Gives back how many new shares one old one became:
 *  1 when only the price changed, null when nobody can tell. 0: a part of the company left, so that its last report no longer goes with the price. age: for how many days news could have come in since.
 *  A split needs a change of the charter (items 3.03 and 5.03), except when the new shares are paid out as a dividend: that is announced weeks before (8.01), and on the day nothing is filed.
 *  A real fall or rise has its reason in the news of that day: results (2.02) or something else. Item 2.01 is a large purchase, sale or division. */
export function judge(r, day, filings, age = 0) {
  const near = (item, before, after = 10) => filings.some((f) => item.test(f.items) && apart(f.filed, day) <= before && apart(day, f.filed) <= after), charter = /3\.03|5\.03/, news = filings.some((f) => !charter.test(f.items) && Math.abs(apart(f.filed, day)) <= 1);
  if (r > 1) {
    const n = round(r, [7]); if (near(/2\.02/, 1, 0)) return n && near(charter, 60) ? null : 1; if (near(/2\.01/, 7)) return 0;
    const announced = near(/8\.01/, 75, -4); if (near(charter, 10)) return n ?? null; if (n && near(charter, 60)) return news && !announced ? null : n;
    const m = n ?? round(r, [1.5]), quiet = age > 5 && !near(/./, 3, 5); return !m ? 1 : quiet && announced ? m : news && !(n && announced) ? 1 : null;
  }
  if (r > 1 / 1.9) return 1; const huge = r < 1 / 3.5, n = round(1 / r);      // hardly any news multiplies a price by more than three and a half overnight
  return !near(charter, huge ? 60 : 10) ? (huge || (!news && age <= 5) ? null : 1) : near(/2\.01/, 7) || (news && !huge) ? null : n ? 1 / n : +r.toPrecision(3);
}
/** Explains the jumps of the day, and once more those of the last ten days that are still open: companies have four days to tell the SEC. */
async function explain(now, fresh, filings) {
  const { splits: old = {}, watch: open = {}, ...rest } = now, splits = Object.fromEntries(Object.entries(old).map(([t, all]) => [t, all.filter(([d]) => apart(d, now.day) < 200)])), watch = {}, found = {};
  for (const [t, [d, r]] of Object.entries({ ...open, ...Object.fromEntries(fresh.map(([t, r]) => [t, [now.day, +r.toFixed(4)]])) })) if (apart(d, now.day) <= 10) {
    const f = await filings(t), n = (found[t] = f ? judge(r, d, f, apart(d, now.day)) : null); splits[t] = (splits[t] ?? []).filter(([x]) => x !== d).concat(n === 1 ? [] : [[d, n]]); if (n === 1 || n === null) watch[t] = [d, r]; }
  for (const t of Object.keys(splits)) if (!splits[t].length) delete splits[t]; const some = (x) => Object.keys(x).length > 0;
  return { found, now: { ...rest, ...(some(splits) && { splits }), ...(some(watch) && { watch }) } };
}

/** A file's bytes as they come in. When the connection breaks, it goes on where it stopped. */
export async function* download(url, pause = 5000) {
  for (let at = 0, k = 1; ; k++) {
    const p = spawn("curl", ["-sSfL", "-A", "financial-dashboard/1.0", "--connect-timeout", "30", "--speed-limit", "100000", "--speed-time", "60", ...(at ? ["-C", at] : []), url], { stdio: ["ignore", "pipe", "pipe"] }), ended = new Promise((ok) => p.on("close", ok)); let said = ""; p.stderr.on("data", (x) => (said += x));
    try { for await (const c of p.stdout) { at += c.length; yield c; } } finally { p.kill(); } const code = await ended; if (code === 0) return;
    if (code === 22 || k === 6) throw new Error(`${new URL(url).host} did not give the file. ${said.trim()}`); await new Promise((r) => setTimeout(r, pause * 2 ** (k - 1)));      // 22: the website said no
  }
}
/** Reads every trading day since the last one that was kept, oldest first; the first time all there are, so that rarely traded companies get a price too. filings(ticker) gives what a company told the SEC lately. */
export async function bringIn({ was, tickers, ask = download, filings = async () => null, save, tell = () => {} }) {
  const page = []; for await (const c of ask(LIST)) page.push(c); const all = daysOn(Buffer.concat(page).toString()); if (!all.length) throw new Error("There are no files on the list."); let now = was;
  for (const { day, url } of all.filter((d) => !was || d.day > was.day).reverse()) {
    const r = reader(), from = Date.now(); let size = 0; await pipeline(ask(url), async function* (s) { for await (const c of s) { size += c.length; yield c; } }, zlib.createGunzip({ chunkSize: 1 << 20 }), async (s) => { for await (const c of s) r.feed(c); });
    const got = r.done(), n = tickers.filter((t) => got.last.has(t)).length; if (got.day !== day) throw new Error(`The file of ${day} holds the trades of ${got.day}.`); if (n < tickers.length / 2) throw new Error(`The file of ${day} has trades for only ${n} of ${tickers.length} companies.`);
    const out = await explain(fill(now, got, tickers), jumps(now, got, tickers), filings); now = out.now; save(now); const kept = Object.values(now.prices).length, jumped = Object.entries(out.found).map(([t, x]) => `${t} ${x === 1 ? "price only" : x === 0 ? "a part of it left" : x === null ? "unclear" : +x.toFixed(4)}`);
    tell(`Share prices of ${day}: ${n} companies by their last trade on IEX, ${kept - n} by an earlier one, ${tickers.length - kept} without. ${got.trades.toLocaleString("en-US")} trades of ${got.last.size} shares, ${(size / 1e9).toFixed(1)} GB in ${Math.round((Date.now() - from) / 1000)} seconds.${jumped.length ? ` Jumps, and new shares for one old one: ${jumped.join(", ")}.` : ""}`);
  }
  return now;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const DATA = new URL("../site/data/", import.meta.url), file = new URL("prices.json", DATA), was = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null, { companies } = JSON.parse(fs.readFileSync(new URL("index.json", DATA), "utf8")), number = new Map(companies.map((c) => [c[0], c[4]]));
  try { if ((await bringIn({ was, tickers: [...number.keys()], filings: async (t) => events(await subsOf(get, number.get(t))), save: (x) => fs.writeFileSync(file, JSON.stringify(x)), tell: console.log })) === was) console.log(`No newer share prices than those of ${was.day}.`); } catch (e) { console.error("The share prices could not be brought up to date.", e.message); process.exitCode = 1; }
}
