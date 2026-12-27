// Share prices: IEX's record of a trading day, made by hand here in the same layout, and what is kept of it.
import test from "node:test"; import assert from "node:assert/strict"; import http from "node:http"; import zlib from "node:zlib";
import { daysOn, reader, split, fill, download, bringIn } from "../update/prices.mjs";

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
test("the closing prices of the day before stand at the start of the record", () => {
  const { close, day, trades } = read(older([packet(listed("AAPL", 340.5), listed("THIN", 12.34), listed("NEW", 0)), packet(trade("AAPL", 345.67))])); assert.deepEqual([...close], [["AAPL", 340.5], ["THIN", 12.34]]); assert.equal(day, "2026-12-24"); assert.equal(trades, 1);
});
test("the record comes in pieces of any size, in the older and the newer kind of file", () => {
  const packets = [packet(listed("AAPL", 340.5)), packet(trade("AAPL", 345.12), quote("AAPL", 345.1, 345.2)), packet(), packet(trade("MSFT", 466.63), trade("AAPL", 345.67))], want = [["AAPL", 345.67], ["MSFT", 466.63]];
  for (const file of [older(packets), newer(packets)]) for (const size of [1, 7, 64, 211, file.length]) { const r = read(file, size); assert.deepEqual([...r.last], want, `in pieces of ${size}`); assert.deepEqual([...r.close], [["AAPL", 340.5]]); }
});
test("packets that aren't IEX's messages are passed over", () => {
  const other = packet(trade("AAPL", 1)); other[23] = 6; const tagged = packet(trade("MSFT", 466.63)), vlan = Buffer.concat([tagged.subarray(0, 12), Buffer.from([0x81, 0, 0, 5]), tagged.subarray(12)]), odd = Buffer.alloc(60); assert.deepEqual([...read(older([other, odd, vlan])).last], [["MSFT", 466.63]]);
});
test("a file of another kind is refused", () => { assert.throws(() => read(Buffer.from("<!DOCTYPE html><title>Please wait</title>")), /not a record/); });
test("a record that breaks off in the middle is refused", () => { const file = older([packet(trade("AAPL", 345.67)), packet(trade("AAPL", 346))]); assert.throws(() => read(file.subarray(0, file.length - 5)), /breaks off/); });

// ---- what is kept ----
const day = (o = {}) => ({ day: "2026-12-24", before: "2026-12-23", last: new Map(), close: new Map(), ...o });
test("each company gets its last trade, or else the closing price of the day before, or else the price it had", () => {
  const was = { day: "2026-12-23", prices: { AAPL: 340.4, THIN: 12.3, GONE: 9, HALT: [3, "2026-12-15"], LONG: [4, "2026-11-20"] } }, now = fill(was, day({ last: new Map([["AAPL", 345.67], ["ETF", 100]]), close: new Map([["AAPL", 340.5], ["THIN", 12.34]]) }), ["AAPL", "THIN", "HALT", "LONG", "NONE"]);
  assert.deepEqual(now, { day: "2026-12-24", prices: { AAPL: 345.67, THIN: [12.34, "2026-12-23"], HALT: [3, "2026-12-15"] } });
});
test("a price that stays gets the date it came from", () => { assert.deepEqual(fill({ day: "2026-12-23", prices: { HALT: 3 } }, day(), ["HALT"]).prices, { HALT: [3, "2026-12-23"] }); });
test("without the day before, only the trades of the day count", () => { assert.deepEqual(fill(null, day({ before: null, last: new Map([["AAPL", 345.67]]), close: new Map([["THIN", 12.34]]) }), ["AAPL", "THIN"]), { day: "2026-12-24", prices: { AAPL: 345.67 } }); });
test("a split shows in the closing price that the exchange restated overnight", () => {
  assert.equal(split(400, 100.1), 4); assert.equal(split(400, 40.02), 10); assert.equal(split(90, 59.9), 1.5); assert.equal(split(0.52, 10.1), 1 / 19); assert.equal(split(0.5, 10), 1 / 20); assert.equal(split(5, 9.7), 1 / 2);
  assert.equal(split(100, 99.2), 1, "a dividend"); assert.equal(split(100, 72), 1, "a division handed to the shareholders"); assert.equal(split(100, 44), 1, "the same, a large one"); assert.equal(split(100, 101), 1); assert.equal(split(undefined, 5), 1); assert.equal(split(5, undefined), 1);
});
test("splits are kept for the market value until the next report has the new number of shares", () => {
  const was = { day: "2026-12-23", prices: { FOUR: 400, TWICE: [30, "2026-12-22"], SAME: 50, OLD: 8 }, splits: { TWICE: [["2026-12-10", 2]], OLD: [["2026-05-01", 0.1]] } }, now = fill(was, day({ last: new Map([["FOUR", 101], ["TWICE", 10.2], ["SAME", 51], ["OLD", 8]]), close: new Map([["FOUR", 100], ["TWICE", 10], ["SAME", 50], ["OLD", 8]]) }), ["FOUR", "TWICE", "SAME", "OLD"]);
  assert.deepEqual(now.splits, { FOUR: [["2026-12-24", 4]], TWICE: [["2026-12-10", 2], ["2026-12-24", 3]] }); assert.equal(now.prices.FOUR, 101);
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
function exchange() { const asked = []; return { asked, ask: async function* (url) { asked.push(url.match(/(\d{8})_|index/)?.[1] ?? "list"); if (/index/.test(url)) return yield Buffer.from(LIST); const d = +url.match(/(\d\d)_IEXTP1/)[1], messages = many.map((t) => { const m = trade(t, 10 + d); m.writeBigInt64LE(BigInt(Date.parse(`2026-12-${d}T18:00:00Z`)) * 1000000n, 2); return m; }); yield zlib.gzipSync(older([packet(...many.map((t) => listed(t, 9 + d))), packet(...messages)])); } }; }
test("the days since the last time are read, oldest first, and kept one by one", async () => {
  const { asked, ask } = exchange(), saved = []; const now = await bringIn({ was: { day: "2026-12-22", prices: { T0: 32 } }, tickers: many, ask, save: (x) => saved.push(x.day) });
  assert.deepEqual(asked, ["list", "20261223", "20261224"]); assert.deepEqual(saved, ["2026-12-23", "2026-12-24"]); assert.equal(now.prices.T0, 34);
});
test("the first time, only the newest day is read", async () => { const { asked, ask } = exchange(), now = await bringIn({ was: null, tickers: [...many, "THIN"], ask, save: () => {} }); assert.deepEqual(asked, ["list", "20261224"]); assert.equal(now.day, "2026-12-24"); assert.equal(now.prices.T7, 34); });
test("nothing is read when there is no new day", async () => { const { asked, ask } = exchange(), was = { day: "2026-12-24", prices: { T0: 34 } }; assert.equal(await bringIn({ was, tickers: many, ask, save: () => assert.fail() }), was); assert.deepEqual(asked, ["list"]); });
test("a record with too few companies in it, or of another day, changes nothing", async () => {
  const { ask } = exchange(), kept = { was: { day: "2026-12-23", prices: {} }, save: () => assert.fail("kept") }; await assert.rejects(bringIn({ ...kept, tickers: [...many, ...Array.from({ length: 60 }, (_, i) => "X" + i)], ask }), /only 40 of 100/);
  const late = async function* (url) { yield* ask(url.replace("20261224", "20261223")); }; await assert.rejects(bringIn({ ...kept, tickers: many, ask: late }), /trades of 2026-12-23/); await assert.rejects(bringIn({ ...kept, tickers: many, ask: async function* () { yield Buffer.from("<p>Moved</p>"); } }), /no files on the list/);
});
