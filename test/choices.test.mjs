// What someone has chosen to see, and links that open on the same view.
import test from "node:test"; import assert from "node:assert/strict"; import { START, clean, toLink, opened } from "../site/choices.js";
const view = (s) => { const { colours, prices, ...rest } = s; return rest; }, shared = (s, saved = null) => opened(saved, "#" + toLink(clean(s)));

test("a link to the starting view names the companies and nothing else", () => assert.equal(toLink(clean(START)), "c=MSFT,AAPL,NVDA"));
test("a link opens on everything that was on show", () => {
  const s = { list: ["MSFT", "BRK.B", "AVGO"], on: ["MSFT", "BRK.B", "AVGO"], who: "AVGO", per: "a", own: true, range: { q: [19, 0], a: [3, 1], y: [4, 0] }, shown: ["rev", "ni"], tables: ["worth"], view: "bar", book: "cash", bookOf: "BRK.B" };
  assert.deepEqual(view(shared(s)), view(clean(s))); assert.equal(toLink(clean(s)), "c=MSFT,BRK.B,AVGO&only=AVGO&by=year&fiscal=yes&dates=3-1&as=bars&charts=rev,ni&tables=worth&page=cash&of=BRK.B");
});
test("companies that are switched off are not in the link, unless that is the one being looked at", () => {
  assert.equal(toLink(clean({ list: ["MSFT", "AAPL", "NVDA"], on: ["MSFT", "NVDA"] })), "c=MSFT,NVDA"); assert.equal(toLink(clean({ list: ["MSFT", "AAPL", "NVDA"], on: ["MSFT"], who: "NVDA" })), "c=MSFT,NVDA&only=NVDA"); assert.equal(toLink(clean({ on: [] })), "c=MSFT,AAPL,NVDA", "with everything off, all are in it");
});
test("no charts and no tables is a view too", () => { const s = shared({ shown: [], tables: [] }); assert.deepEqual(s.shown, []); assert.deepEqual(s.tables, []); });
test("a link decides the view, whatever the person who opens it had chosen before", () => {
  const mine = { list: ["TSLA", "F"], on: ["F"], per: "a", view: "table", shown: ["ni"], colours: { TSLA: 4, F: 5 }, range: { q: [7, 0], a: [4, 0], y: [4, 0] } }, s = opened(mine, "#c=AMD,INTC");
  assert.deepEqual(view(s), view(clean({ list: ["AMD", "INTC"], on: ["AMD", "INTC"] }))); assert.deepEqual(s.colours, { AMD: 0, INTC: 1 });
});
test("share prices come along, and the newer one wins", () => {
  const theirs = clean({ list: ["AVGO", "AMD"], on: ["AVGO"], prices: { AVGO: [312.5, "2026-12-20"], AMD: [200, "2026-12-20"] } }); assert.equal(toLink(theirs), "c=AVGO&price=AVGO:312.5:2026-12-20", "only for the companies on show");
  assert.deepEqual(opened(null, "#" + toLink(theirs)).prices, { AVGO: [312.5, "2026-12-20"] }); assert.deepEqual(opened({ prices: { AVGO: [320, "2026-12-24"], F: [12, "2026-01-02"] } }, "#" + toLink(theirs)).prices, { AVGO: [320, "2026-12-24"], F: [12, "2026-01-02"] }); assert.deepEqual(opened({ prices: { AVGO: [290, "2026-11-01"] } }, "#" + toLink(theirs)).prices.AVGO, [312.5, "2026-12-20"]);
});
test("without a link the saved choices stay, and anything damaged is put right", () => {
  assert.deepEqual(opened({ list: ["F"], on: ["F"], per: "y" }, "").list, ["F"]); for (const h of ["", "#", "#about", "#c=", "#c=<script>", "#c=,,"]) assert.deepEqual(opened(null, h), clean(null), h);
  const s = opened(null, "#c=msft, aapl,MSFT,%3Cb%3E,A,B,C,D,E,F&by=never&dates=99-3&as=pie&charts=rev,nonsense&page=x&of=ZZ&only=ZZ&price=MSFT:abc:2026-01-01,AAPL:5"); assert.deepEqual(s.list, ["MSFT", "AAPL", "A", "B", "C", "D"]); assert.deepEqual([s.per, s.view, s.book, s.bookOf, s.who, s.shown, s.prices, s.range.q], ["q", "line", "income", null, null, ["rev"], {}, [19, 0]]);
});
