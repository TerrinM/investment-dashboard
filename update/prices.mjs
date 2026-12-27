// Brings in share prices. IEX, a U.S. stock exchange, gives away everything it sent out on a trading day the morning after, as one file
// of 4 to 10 GB. This reads the file as it comes in, keeps each company's last trade, and stores nothing else.
// usage: node update/prices.mjs
import fs from "node:fs"; import zlib from "node:zlib"; import { spawn } from "node:child_process"; import { pipeline } from "node:stream/promises"; import { fileURLToPath } from "node:url";
const LIST = "https://marketdata.iex.io/equities/pcaps/index.html";

/** The trading days on IEX's list, newest first. */
export const daysOn = (html) => [...new Map([...html.matchAll(/href="([^"]*?(\d{4})(\d\d)(\d\d)_IEXTP1_TOPS1\.6\.pcap\.gz)"/g)].map((m) => [`${m[2]}-${m[3]}-${m[4]}`, new URL(m[1], LIST).href]))].map(([day, url]) => ({ day, url })).sort((a, b) => (a.day < b.day ? 1 : -1));

const TRADE = 0x54, CANCELLED = 0x42, LISTED = 0x44, EXTENDED = 0x40;
/** Reads such a file piece by piece: network packets, each with some of IEX's messages in it. Gives back each share's last trade in regular hours,
 *  and its official closing price of the day before, which stands at the start and is restated if the share was split overnight. */
export function reader() {
  const shares = new Map(), close = new Map(); let rest = Buffer.alloc(0), kind = 0, time = 0, trades = 0;
  const long = (b, p) => b.readUInt32LE(p) + b.readUInt32LE(p + 4) * 2 ** 32, name = (b, m) => b.latin1Slice(m + 10, m + 18).trimEnd();
  function message(b, m, type) {
    if (type === LISTED) { const price = long(b, m + 22) / 1e4; if (price > 0) close.set(name(b, m), price); return; }
    const s = name(b, m), x = shares.get(s), id = long(b, m + 30); if (type === CANCELLED) { if (x?.id === id) { if (x.before) shares.set(s, x.before); else shares.delete(s); } return; }
    if (b[m + 1] & EXTENDED) return; if (x) x.before = null; shares.set(s, { price: long(b, m + 22) / 1e4, id, before: x }); time = long(b, m + 2); trades++;
  }
  function packet(b, p, end) {
    let q = p + 12; if (b[q] === 0x81 && b[q + 1] === 0) q += 4; if (b[q] !== 8 || b[q + 1] !== 0 || b[q + 11] !== 17) return;      // only Internet packets (IPv4) of the kind IEX uses (UDP)
    const head = q + 10 + (b[q + 2] & 15) * 4; let m = head + 40; if (m > end) return;
    for (let left = b[head + 14] | (b[head + 15] << 8); left > 0 && m + 2 < end; left--) { const size = b[m] | (b[m + 1] << 8), type = b[m + 2]; m += 2; if ((type === TRADE || type === LISTED || type === CANCELLED) && m + size <= end) message(b, m, type); m += size; }
  }
  return {
    feed(piece) {
      const b = rest.length ? Buffer.concat([rest, piece]) : piece, n = b.length; let p = 0; const until = (size) => { if (size < 12 || size > 1e6) throw new Error("This is not a record of a trading day."); return p + size; };
      if (!kind) { if (n < 24) return void (rest = b); const mark = b.readUInt32LE(0); if (mark === 0xa1b2c3d4 || mark === 0xa1b23c4d) { kind = 1; p = 24; } else if (mark === 0x0a0d0d0a && b.readUInt32LE(8) === 0x1a2b3c4d) kind = 2; else until(0); }
      if (kind === 1) while (p + 16 <= n) { const end = until(16 + b.readUInt32LE(p + 8)); if (end > n) break; packet(b, p + 16, end); p = end; }
      else while (p + 12 <= n) { const end = until(b.readUInt32LE(p + 4)); if (end > n) break; if (b.readUInt32LE(p) === 6) packet(b, p + 28, Math.min(end, p + 28 + b.readUInt32LE(p + 20))); p = end; }
      rest = b.subarray(p);
    },
    done() { if (!kind || rest.length) throw new Error("The record breaks off."); return { last: new Map([...shares].map(([s, x]) => [s, x.price])), close, trades, day: new Date(time / 1e6).toISOString().slice(0, 10) }; },
  };
}

/** How many new shares one old share became overnight, from its price before and the same price as the exchange restated it: 4 for a 4-for-1 split, 0.1 for 1-for-10, as a rule 1. A division handed to the shareholders lowers the price too, but hardly ever to exactly a half or a third. */
export function split(was, now) {
  const r = was / now; if (r < 1 / 1.4) return 1 / Math.round(1 / r); if (!(r > 1.4)) return 1;
  const n = Math.abs(r / 1.5 - 1) < 0.02 ? 1.5 : Math.round(r); return Math.abs(r / n - 1) < 0.03 ? n : 1;
}
const apart = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
/** The prices to keep after a day: { day, prices: { TICKER: price, or [price, its day] when that is another day }, splits: { TICKER: [day, new shares for one old][] } }. */
export function fill(was, { day, before, last, close }, tickers) {
  const prices = {}, splits = {};
  for (const t of tickers) {
    const x = was?.prices[t], [had, on] = x == null ? [] : [x].flat().concat(was.day), c = before ? close.get(t) : undefined; if (last.has(t)) prices[t] = last.get(t); else if (c) prices[t] = [c, before]; else if (had && apart(on, day) <= 30) prices[t] = [had, on];
    const n = had && c && apart(on, before) <= 5 ? split(had, c) : 1, all = (was?.splits?.[t] ?? []).filter(([d]) => apart(d, day) < 200).concat(n === 1 ? [] : [[day, n]]); if (all.length) splits[t] = all;
  }
  return { day, prices, ...(Object.keys(splits).length && { splits }) };
}

/** A file's bytes as they come in. When the connection breaks, it goes on where it stopped. */
export async function* download(url, pause = 5000) {
  for (let at = 0, k = 1; ; k++) {
    const p = spawn("curl", ["-sSfL", "-A", "financial-dashboard/1.0", "--connect-timeout", "30", "--speed-limit", "100000", "--speed-time", "60", ...(at ? ["-C", at] : []), url], { stdio: ["ignore", "pipe", "pipe"] }), ended = new Promise((ok) => p.on("close", ok)); let said = ""; p.stderr.on("data", (x) => (said += x));
    try { for await (const c of p.stdout) { at += c.length; yield c; } } finally { p.kill(); } const code = await ended; if (code === 0) return;
    if (code === 22 || k === 6) throw new Error(`${new URL(url).host} did not give the file. ${said.trim()}`); await new Promise((r) => setTimeout(r, pause * 2 ** (k - 1)));      // 22: the website said no
  }
}
/** Reads every trading day since the last one that was kept, oldest first; the first time only the newest. */
export async function bringIn({ was, tickers, ask = download, save, tell = () => {} }) {
  const page = []; for await (const c of ask(LIST)) page.push(c); const all = daysOn(Buffer.concat(page).toString()); if (!all.length) throw new Error("There are no files on the list."); let now = was;
  for (const [i, { day, url }] of [...all.entries()].filter(([i, d]) => (was ? d.day > was.day : !i)).reverse()) {
    const r = reader(), from = Date.now(); let size = 0; await pipeline(ask(url), async function* (s) { for await (const c of s) { size += c.length; yield c; } }, zlib.createGunzip({ chunkSize: 1 << 20 }), async (s) => { for await (const c of s) r.feed(c); });
    const got = r.done(), n = tickers.filter((t) => got.last.has(t)).length; if (got.day !== day) throw new Error(`The file of ${day} holds the trades of ${got.day}.`); if (n < tickers.length / 2) throw new Error(`The file of ${day} has trades for only ${n} of ${tickers.length} companies.`);
    now = fill(now, { ...got, before: all[i + 1]?.day ?? null }, tickers); save(now); const kept = Object.values(now.prices).length, fresh = Object.entries(now.splits ?? {}).filter(([, x]) => x.at(-1)[0] === day);
    tell(`Share prices of ${day}: ${n} companies by their last trade on IEX, ${kept - n} by an earlier price, ${tickers.length - kept} without. ${got.trades.toLocaleString("en-US")} trades of ${got.last.size} shares, ${(size / 1e9).toFixed(1)} GB in ${Math.round((Date.now() - from) / 1000)} seconds.${fresh.length ? ` Split: ${fresh.map(([t, x]) => `${t} ${+x.at(-1)[1].toFixed(4)}`).join(", ")}.` : ""}`);
  }
  return now;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const DATA = new URL("../site/data/", import.meta.url), file = new URL("prices.json", DATA), was = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null, tickers = JSON.parse(fs.readFileSync(new URL("index.json", DATA), "utf8")).companies.map((c) => c[0]);
  try { if ((await bringIn({ was, tickers, save: (x) => fs.writeFileSync(file, JSON.stringify(x)), tell: console.log })) === was) console.log(`No newer share prices than those of ${was.day}.`); } catch (e) { console.error("The share prices could not be brought up to date.", e.message); process.exitCode = 1; }
}
