// Share prices: IEX's record of a trading day, made by hand here in the same layout, and what is kept of it.
import test from "node:test"; import assert from "node:assert/strict"; import http from "node:http"; import zlib from "node:zlib";
import { daysOn, reader, fill, jumps, judge, download, bringIn } from "../update/prices.mjs";

// ---- a record of a day, piece by piece ----
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; }, u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; }, i64 = (n) => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(n)); return b; };
const at = (time) => BigInt(Date.parse(`2026-12-24T${time}Z`)) * 1000000n, named = (s) => Buffer.from(s.padEnd(8)), dollars = (x) => i64(Math.round(x * 1e4));
const trade = (s, price, { flags = 0, time = "17:30:00", id = 1 } = {}) => Buffer.concat([Buffer.from([0x54, flags]), i64(at(time)), named(s), u32(100), dollars(price), i64(id)]);
const cancelled = (s, price, id) => Buffer.concat([Buffer.from([0x42, 0]), i64(at("17:31:00")), named(s), u32(100), dollars(price), i64(id)]);
const listed = (s, close) => Buffer.concat([Buffer.from([0x44, 0]), i64(at("12:00:00")), named(s), u32(100), dollars(close), Buffer.from([1])]);
const quote = (s, bid, ask) => Buffer.concat([Buffer.from([0x51, 0]), i64(at("17:29:59")), named(s), u32(300), dollars(bid), dollars(ask), u32(200)]);
/** One packet as it went over the network: Ethernet, IP and UDP around IEX's own header and its messages. */
function packet(...messages) {
  const body = Buffer.concat(messages.flatMap((m) => [u16(m.length), m])), head = Buffer.alloc(40); head[0] = 1; head.writeUInt16LE(0x8003, 2); head.writeUInt16LE(body.length, 12); head.writeUInt16LE(messages.length, 14);
  const ether = Buffer.alloc(14), ip = Buffer.alloc(20), udp = Buffer.alloc(8), size = 40 + body.length; ether.writeUInt16BE(0x0800, 12); ip[0] = 0x45; ip.writeUInt16BE(28 + size, 2); ip[8] = 64; ip[9] = 17; udp.writeUInt16BE(10378, 2); udp.writeUInt16BE(8 + size, 4); return Buffer.concat([ether, ip, udp, head, body]);
}
const older = (packets) => Buffer.concat([Buffer.from("d4c3b2a1020004000000000000000000ffff000001000000", "hex"), ...packets.flatMap((p) => [u32(1), u32(0), u32(p.length), u32(p.length), p])]);
const block = (type, body) => { const full = Buffer.concat([body, Buffer.alloc((4 - (body.length % 4)) % 4)]), size = u32(full.length + 12); return Buffer.concat([u32(type), size, full, size]); };
const newer = (packets) => Buffer.concat([block(0x0a0d0d0a, Buffer.from("4d3c2b1a01000000ffffffffffffffff", "hex")), block(1, Buffer.from("01000000ffff0000", "hex")), ...packets.map((p) => block(6, Buffer.concat([u32(0), u32(0), u32(1), u32(p.length), u32(p.length), p])))]);
const read = (file, size = file.length) => { const r = reader(); for (let i = 0; i < file.length; i += size) r.feed(file.subarray(i, i + size)); return r.done(); };

test("the trading days on IEX's list are found, newest first, one file for each", () => {
  const row = (day, kind) => `<tr><td class="date">${day}</td><td><a href="./${day.slice(0, 4)}/${day.slice(5, 7)}/${day.replaceAll("-", "")}_IEXTP1_${kind}.pcap.gz">file</a></td><td><a class="download" href="./${day.slice(0, 4)}/${day.slice(5, 7)}/${day.replaceAll("-", "")}_IEXTP1_${kind}.pcap.gz" download>Download</a></td></tr>`;
  const list = ["2026-12-23", "2026-12-24"].flatMap((d) => ["DEEP1.0", "TOPS1.6"].map((k) => row(d, k))).join("");
  assert.deepEqual(daysOn(list), [{ day: "2026-12-24", url: "https://marketdata.iex.io/equities/pcaps/2026/12/20261224_IEXTP1_TOPS1.6.pcap.gz" }, { day: "2026-12-23", url: "https://marketdata.iex.io/equities/pcaps/2026/12/20261223_IEXTP1_TOPS1.6.pcap.gz" }]);
  assert.deepEqual(daysOn("<p>Nothing here</p>"), []);
});
test("a share's price is its last trade in regular hours", () => {
  const { last } = read(older([packet(trade("AAPL", 345.12), quote("AAPL", 345.1, 345.2), trade("BRK.B", 512.5)), packet(), packet(quote("MSFT", 466.6, 466.7), trade("AAPL", 345.67)), packet(trade("AAPL", 351, { flags: 0x40, time: "18:30:00" }), trade("PENNY", 0.0312, { flags: 0xa0 }))]));
  assert.deepEqual([...last], [["AAPL", 345.67], ["BRK.B", 512.5], ["PENNY", 0.0312]]);
});
test("a trade that was cancelled doesn't count, and the one before it does", () => {
  const { last } = read(older([packet(trade("AAA", 20, { id: 7 }), trade("AAA", 2000, { id: 8 }), trade("BBB", 5, { id: 9 }), trade("CCC", 6, { id: 10 })), packet(cancelled("AAA", 2000, 8), cancelled("BBB", 5, 9), cancelled("CCC", 6, 99))]));
  assert.deepEqual([...last], [["AAA", 20], ["CCC", 6]]);
});
test("the first trade of the day is kept too, to see what changed overnight", () => {
  const { first, day, trades } = read(older([packet(trade("AAPL", 351, { flags: 0x40, time: "13:00:00" }), trade("AAPL", 345.12, { id: 1 }), trade("AAA", 2000, { id: 2 })), packet(trade("AAPL", 345.67, { id: 3 }), cancelled("AAA", 2000, 2), trade("AAA", 20, { id: 4 })), packet(cancelled("AAPL", 345.67, 3), trade("AAPL", 346, { id: 5 }))]));
  assert.deepEqual([...first].sort(), [["AAA", 20], ["AAPL", 345.12]]); assert.equal(day, "2026-12-24"); assert.equal(trades, 5);
});
test("the record comes in pieces of any size, in the older and the newer kind of file", () => {
  const packets = [packet(listed("AAPL", 340.5)), packet(trade("AAPL", 345.12), quote("AAPL", 345.1, 345.2)), packet(), packet(trade("MSFT", 466.63), trade("AAPL", 345.67))], want = [["AAPL", 345.67], ["MSFT", 466.63]];
  for (const file of [older(packets), newer(packets)]) for (const size of [1, 7, 64, 211, file.length]) { const r = read(file, size); assert.deepEqual([...r.last], want, `in pieces of ${size}`); assert.deepEqual([...r.first], [["AAPL", 345.12], ["MSFT", 466.63]]); }
});
test("packets that aren't IEX's messages are passed over", () => {
  const other = packet(trade("AAPL", 1)); other[23] = 6; const tagged = packet(trade("MSFT", 466.63)), vlan = Buffer.concat([tagged.subarray(0, 12), Buffer.from([0x81, 0, 0, 5]), tagged.subarray(12)]), odd = Buffer.alloc(60); assert.deepEqual([...read(older([other, odd, vlan])).last], [["MSFT", 466.63]]);
});
test("a file of another kind is refused", () => { assert.throws(() => read(Buffer.from("<!DOCTYPE html><title>Please wait</title>")), /not a record/); });
test("a record that breaks off in the middle is refused", () => { const file = older([packet(trade("AAPL", 345.67)), packet(trade("AAPL", 346))]); assert.throws(() => read(file.subarray(0, file.length - 5)), /breaks off/); });

// ---- what is kept ----
const day = (o = {}) => ({ day: "2026-12-24", last: new Map(), first: new Map(), ...o });
test("each company gets its last trade, or else the price it had, for up to thirty days", () => {
  const was = { day: "2026-12-23", prices: { AAPL: 340.4, THIN: 12.3, GONE: 9, HALT: [3, "2026-12-15"], LONG: [4, "2026-11-20"] }, splits: { AAPL: [["2026-12-01", 2]] } }, now = fill(was, day({ last: new Map([["AAPL", 345.67], ["ETF", 100]]) }), ["AAPL", "THIN", "HALT", "LONG", "NONE"]);
  assert.deepEqual(now, { day: "2026-12-24", prices: { AAPL: 345.67, THIN: [12.3, "2026-12-23"], HALT: [3, "2026-12-15"] }, splits: { AAPL: [["2026-12-01", 2]] } });
});
test("days read again don't take the place of a newer price", () => { assert.deepEqual(fill({ day: "2026-12-16", prices: { THIN: [12.3, "2026-12-24"] } }, day({ day: "2026-12-17" }), ["THIN"]).prices, { THIN: [12.3, "2026-12-24"] }); });
test("a price that changed a lot overnight stands out, measured from the last trade before to the first one after", () => {
  const was = { day: "2026-12-23", prices: { TEN: 1208.88, HALF: [10, "2026-12-18"], CRASH: 25, UP: 10, SAME: 50, LATER: [9, "2026-12-24"], QUIET: 7, FELL: 10 } }, got = jumps(was, day({ first: new Map([["TEN", 120.37], ["HALF", 20.5], ["CRASH", 17], ["UP", 14.1], ["SAME", 49], ["LATER", 90], ["NEW", 5], ["FELL", 7.5]]) }), ["TEN", "HALF", "CRASH", "UP", "SAME", "LATER", "NEW", "QUIET", "FELL"]);
  assert.deepEqual(got.map(([t, r]) => [t, +r.toFixed(2)]), [["TEN", 10.04], ["HALF", 0.49], ["CRASH", 1.47], ["UP", 0.71]]); assert.deepEqual(jumps(null, day({ first: new Map([["TEN", 120]]) }), ["TEN"]), []);
});
const told = (...x) => x.map(([filed, items]) => ({ filed, items }));
test("a split is a jump to a round part of the price, by a company that changed its charter for it", () => {
  assert.equal(judge(10.04, "2024-06-10", told(["2024-05-22", "2.02,7.01,9.01"], ["2024-06-07", "5.03,9.01"])), 10, "Nvidia, June 2024"); assert.equal(judge(8.2, "2026-11-20", told(["2026-11-19", "5.03,9.01"])), 8, "Sandisk, November 2026"); assert.equal(judge(20.6, "2022-07-18", told(["2022-06-03", "5.03,5.07"])), 20, "Alphabet, July 2022: the charter had changed weeks before"); assert.equal(judge(2.03, "2024-06-12", told(["2024-05-16", "5.03,5.07,9.01"], ["2024-05-20", "8.01,9.01"], ["2024-06-12", "8.01"])), 2, "Amphenol, June 2024: and it told the SEC again on the day"); assert.equal(judge(2.01, "2026-10-29", told(["2026-10-28", "5.03"], ["2026-11-03", "2.02,9.01"])), 2, "the results came the week after");
  assert.equal(judge(0.102, "2026-12-11", told(["2026-12-09", "5.03,7.01,9.01"])), 0.1, "Cypherpunk, December 2026: ten shares became one"); assert.equal(judge(0.52, "2026-12-11", told(["2026-12-14", "3.03,5.03"])), 0.5, "filed a few days later"); assert.equal(judge(0.049, "2026-11-17", told(["2026-10-20", "5.03,5.07"], ["2026-11-17", "7.01"])), 0.05, "twenty times the price: news doesn't do that, a change of the charter weeks before does");
  assert.equal(judge(0.1136, "2026-12-11", told(["2026-12-10", "3.03,5.03"])), 0.114, "not close to a round number: what the price says, which keeps the market value where it was");
});
test("a split paid out as a dividend needs no new charter, but it is announced weeks before, and nothing happens on the day", () => {      // Monster Beverage, March 2023; StoneX, March 2025
  const monster = told(["2023-02-28", "2.02,8.01,9.01"], ["2023-03-08", "5.02"]); assert.equal(judge(1.99, "2023-03-28", monster, 0), null, "on the day itself bad news may still be on its way"); assert.equal(judge(1.99, "2023-03-28", monster, 6), 2); assert.equal(judge(1.51, "2023-03-28", monster, 6), 1.5);
  assert.equal(judge(1.99, "2023-03-28", [...monster, ...told(["2023-03-31", "8.01,9.01"])], 6), null, "news that week"); assert.equal(judge(1.51, "2023-03-28", [...monster, ...told(["2023-03-27", "2.02"])], 6), 1); assert.equal(judge(1.99, "2023-03-28", told(["2023-02-28", "2.02,9.01"]), 6), null, "nothing announced"); assert.equal(judge(0.5, "2023-03-28", monster, 6), 1, "a reverse split always needs one"); assert.equal(judge(1.51, "2023-03-28", monster, 3), null, "companies have four days to tell the SEC"); assert.equal(judge(1.99, "2023-03-28", [...monster, ...told(["2023-03-28", "5.02"])]), null, "a new director on the day says nothing about the price");
});
test("bad news, good news and offers to buy the company are no splits", () => {
  const day = "2026-10-29", poor = ["2026-10-28", "2.02,9.01"]; assert.equal(judge(1.67, day, told(poor)), 1, "40% less after poor results"); assert.equal(judge(2.02, day, told(poor)), 1, "half, after poor results"); assert.equal(judge(1.5, day, told(poor, ["2026-09-20", "5.03,9.01"])), 1, "a third less");
  assert.equal(judge(1.97, day, told([day, "7.01,8.01,9.01"])), 1, "half, after a drug failed its trial"); assert.equal(judge(1.5, day, told([day, "8.01"], ["2026-09-10", "8.01"])), 1); assert.equal(judge(1.6, day, told(poor, ["2026-10-27", "2.01,9.01"])), 1, "poor results in the week a purchase went through");
  assert.equal(judge(0.55, day, told([day, "1.01,3.03,8.01"])), 1, "an offer 80% above the price, with a new rights plan"); assert.equal(judge(0.5, day, told([day, "8.01"])), 1, "twice the price after good news"); assert.equal(judge(0.5, day, told([day, "8.01"], ["2026-09-20", "5.03"])), 1, "and the charter had changed weeks before"); assert.equal(judge(1.75, day, []), 1, "no split is that uneven");
});
test("when it can't be told whether shares were split, or a part of the company left, that is said instead of guessed", () => {
  const day = "2026-10-29"; assert.equal(judge(5.5, "2026-10-01", told(["2026-10-01", "1.01,2.01,5.02,7.01,9.01"])), 0, "Corteva, October 2026: its seed business became a company of its own");
  assert.equal(judge(2.02, day, []), null, "half the price without a word"); assert.equal(judge(1.5, day, [], 6), null, "a third less, and still not a word"); assert.equal(judge(2.02, day, told(["2026-10-28", "2.02,9.01"], ["2026-09-20", "5.03,9.01"])), null, "poor results, and the charter changed weeks before"); assert.equal(judge(1.98, day, told([day, "7.01,9.01"], ["2026-09-20", "5.03,9.01"])), null, "other news, and the same");
  assert.equal(judge(1.52, day, told(["2026-10-27", "5.03"])), null, "a third less with a change of the charter that week"); assert.equal(judge(0.1, day, [], 8), null, "ten times the price without a word"); assert.equal(judge(0.1, day, told([day, "8.01"])), null, "or with one, but not about the shares"); assert.equal(judge(0.05, "2026-12-01", told(["2026-12-01", "2.01,3.03,5.01,5.03"])), null, "a merger and a reverse split in one: nobody knows the new count");
  assert.equal(judge(0.5, day, []), null, "twice the price without a word: it may still come"); assert.equal(judge(0.5, day, [], 6), 1, "it didn't, and a reverse split needs one"); assert.equal(judge(0.49, day, told(["2026-10-28", "1.01,8.01"], [day, "3.03,5.03"])), null, "an offer to buy it, and new rights against that");
});

// ---- fetching ----
/** A small website of our own, closed again when the test ends, however it ends. */
const site = async (t, answer) => { const server = http.createServer(answer); await new Promise((r) => server.listen(0, "127.0.0.1", r)); t.after(() => { server.closeAllConnections(); server.close(); }); return `http://127.0.0.1:${server.address().port}/file`; };
test("a download that breaks off goes on where it stopped", async (t) => {
  const whole = Buffer.from(Array.from({ length: 300000 }, (_, i) => (i * 7 + (i >> 8)) & 255)), asked = [], url = await site(t, (q, a) => {
    asked.push([q.headers.range, q.headers["user-agent"]]); const from = +(q.headers.range?.match(/bytes=(\d+)-/)?.[1] ?? 0), rest = whole.subarray(from); a.writeHead(from ? 206 : 200, { "content-length": rest.length, "accept-ranges": "bytes", ...(from && { "content-range": `bytes ${from}-${whole.length - 1}/${whole.length}` }) }); if (asked.length < 3) { a.write(rest.subarray(0, 100000)); setTimeout(() => a.destroy(), 150); } else a.end(rest); });
  const got = []; for await (const c of download(url, 1)) got.push(c);
  assert.deepEqual(asked, [[undefined, "financial-dashboard/1.0"], ["bytes=100000-", "financial-dashboard/1.0"], ["bytes=200000-", "financial-dashboard/1.0"]]); assert.ok(Buffer.concat(got).equals(whole));
});
test("a refusal is taken for an answer", async (t) => { let asked = 0; const url = await site(t, (q, a) => { asked++; a.writeHead(403); a.end("no"); }); await assert.rejects(async () => { for await (const _ of download(url, 1)); }, /403/); assert.equal(asked, 1); });
const LIST = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"].map((d) => `<a href="./2026/12/${d.replaceAll("-", "")}_IEXTP1_TOPS1.6.pcap.gz">`).join(""), many = Array.from({ length: 40 }, (_, i) => "T" + i);
/** An exchange on which every company trades at 10 + the day of the month. */
function exchange() { const asked = []; return { asked, ask: async function* (url) { asked.push(url.match(/(\d{8})_|index/)?.[1] ?? "list"); if (/index/.test(url)) return yield Buffer.from(LIST); const d = +url.match(/(\d\d)_IEXTP1/)[1], messages = many.map((t) => { const m = trade(t, 10 + d); m.writeBigInt64LE(BigInt(Date.parse(`2026-12-${d}T18:00:00Z`)) * 1000000n, 2); return m; }); yield zlib.gzipSync(older([packet(...messages)])); } }; }
test("the days since the last time are read, oldest first, and kept one by one", async () => {
  const { asked, ask } = exchange(), saved = []; const now = await bringIn({ was: { day: "2026-12-22", prices: { T0: 32 } }, tickers: many, ask, save: (x) => saved.push(x.day) });
  assert.deepEqual(asked, ["list", "20261223", "20261224"]); assert.deepEqual(saved, ["2026-12-23", "2026-12-24"]); assert.equal(now.prices.T0, 34);
});
test("the first time, every day on the list is read, so that rarely traded companies get a price too", async () => {
  const { asked, ask } = exchange(), rare = async function* (url) { if (/20261222/.test(url)) { const m = trade("RARE", 7); m.writeBigInt64LE(BigInt(Date.parse("2026-12-22T18:00:00Z")) * 1000000n, 2); yield zlib.gzipSync(older([packet(m, ...many.map((t) => { const x = trade(t, 32); x.writeBigInt64LE(BigInt(Date.parse("2026-12-22T18:00:00Z")) * 1000000n, 2); return x; }))])); asked.push("20261222"); } else yield* ask(url); };
  const now = await bringIn({ was: null, tickers: [...many, "RARE"], ask: rare, save: () => {} }); assert.deepEqual(asked, ["list", "20261221", "20261222", "20261223", "20261224"]); assert.equal(now.day, "2026-12-24"); assert.equal(now.prices.T7, 34); assert.deepEqual(now.prices.RARE, [7, "2026-12-22"]);
});
/** Prices of one company, T0, day by day; the others stay at 10. */
const trading = (byDay) => async function* (url) { if (/index/.test(url)) return yield Buffer.from(LIST); const d = url.match(/(\d\d)_IEXTP1/)[1]; yield zlib.gzipSync(older([packet(...many.map((t) => { const m = trade(t, t === "T0" ? byDay[d] : 10); m.writeBigInt64LE(BigInt(Date.parse(`2026-12-${d}T18:00:00Z`)) * 1000000n, 2); return m; }))])); };
test("after a split the company's filings are looked up, once, and the split is kept", async () => {
  const asked = [], said = [], filings = async (t) => { asked.push(t); return told(["2026-12-22", "5.03,9.01"]); }, now = await bringIn({ was: { day: "2026-12-22", prices: { T0: 400, T1: 10 }, splits: { T1: [["2026-11-20", 8]] } }, tickers: many, ask: trading({ 23: 101, 24: 102 }), filings, save: () => {}, tell: (x) => said.push(x) });
  assert.deepEqual(now, { day: "2026-12-24", prices: { ...Object.fromEntries(many.map((t) => [t, 10])), T0: 102 }, splits: { T1: [["2026-11-20", 8]], T0: [["2026-12-23", 4]] } }); assert.deepEqual(asked, ["T0"]); assert.match(said[0], /T0 4\b/);
});
test("a jump nobody has explained yet is looked at again on the days after", async () => {
  const start = { day: "2026-12-21", prices: { T0: 0.5 } }, filings = (from) => { let n = 0; return async () => (++n >= from ? told(["2026-12-23", "3.03,5.03"]) : []); }, prices = trading({ 22: 5, 23: 5.1, 24: 5.2 });
  const saved = [], now = await bringIn({ was: start, tickers: many, ask: prices, filings: filings(2), save: (x) => saved.push(structuredClone(x)) }); assert.deepEqual(saved[0].splits, { T0: [["2026-12-22", null]] }, "first it is unclear"); assert.deepEqual(now.splits, { T0: [["2026-12-22", 0.1]] }, "then the filing is there"); assert.equal(now.watch, undefined);
  const silent = await bringIn({ was: start, tickers: many, ask: prices, filings: async () => null, save: () => {} }); assert.deepEqual(silent.splits, { T0: [["2026-12-22", null]] }, "also when the SEC doesn't answer"); assert.deepEqual(silent.watch, { T0: ["2026-12-22", 0.1] });
  const crash = await bringIn({ was: { day: "2026-12-21", prices: { T0: 25 } }, tickers: many, ask: trading({ 22: 15, 23: 15, 24: 15 }), filings: async () => told(["2026-12-22", "2.02"]), save: () => {} }); assert.equal(crash.splits, undefined, "a crash is a price like any other"); assert.deepEqual(crash.watch, { T0: ["2026-12-22", 1.6667] });
});
test("old splits and old questions are dropped", async () => {
  const now = await bringIn({ was: { day: "2026-12-23", prices: { T0: 10 }, splits: { T0: [["2026-05-01", 2], ["2026-11-20", 8]], T1: [["2026-05-01", 2]] }, watch: { T2: ["2026-12-01", 1.7] } }, tickers: many, ask: trading({ 24: 10 }), filings: async () => assert.fail("asked"), save: () => {} }); assert.deepEqual(now.splits, { T0: [["2026-11-20", 8]] }); assert.equal(now.watch, undefined);
});
test("nothing is read when there is no new day", async () => { const { asked, ask } = exchange(), was = { day: "2026-12-24", prices: { T0: 34 } }; assert.equal(await bringIn({ was, tickers: many, ask, save: () => assert.fail() }), was); assert.deepEqual(asked, ["list"]); });
test("a record with too few companies in it, or of another day, changes nothing", async () => {
  const { ask } = exchange(), kept = { was: { day: "2026-12-23", prices: {} }, save: () => assert.fail("kept") }; await assert.rejects(bringIn({ ...kept, tickers: [...many, ...Array.from({ length: 60 }, (_, i) => "X" + i)], ask }), /only 40 of 100/);
  const late = async function* (url) { yield* ask(url.replace("20261224", "20261223")); }; await assert.rejects(bringIn({ ...kept, tickers: many, ask: late }), /trades of 2026-12-23/); await assert.rejects(bringIn({ ...kept, tickers: many, ask: async function* () { yield Buffer.from("<p>Moved</p>"); } }), /no files on the list/);
});
