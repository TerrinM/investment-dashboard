// The dashboard: what is chosen, what is drawn, and what happens on a click.
import { records, first, everyone, load, quotes, quote, splits } from "./data.js"; import { timeline, describe, list } from "./periods.js"; import { METRICS, STATEMENTS, valuation, splitSince, yearOn, restated } from "./metrics.js";
import { usd, pct, change, dollars, times, table } from "./format.js"; import { scale, path, across, under, spread } from "./chart.js"; import { search } from "./search.js"; import { picture } from "./picture.js";
import { MOST, TABLES, START, clean, isLink, opened } from "./choices.js"; import { sharing } from "./share.js";
const $ = (id) => document.getElementById(id), esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`), M = new Map(METRICS.map((m) => [m.id, m]));
const CHECK = '<svg class="ic" viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 7.4l3 3 6-6.6"/></svg>', LARGER = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>';

// ---- what is chosen ----
const KEY = "investment-dashboard";
let state = START, made = "", hover = null, big = null, editing = null, draft = "", D = null, downloads = null;
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} };
/** A change someone makes: shown and saved. A link they came in on has then done its work. */
function set(change) { state = clean({ ...state, ...change }); hover = null; keep(); if (isLink(location.hash)) history.replaceState(null, "", location.pathname + location.search); paint(); }
const flip = (a, x) => (a.includes(x) ? a.filter((y) => y !== x) : [...a, x]);
/** The share price someone typed, until one of that day or a later one comes in. */
const typed = (t) => { const mine = state.prices[t], came = quote(t); return mine && !(came?.[1] >= mine[1]) ? mine : null; }, priceOf = (t) => typed(t) ?? quote(t);
const day = (d, year = true) => { const [y, m, n] = d.split("-").map(Number); return new Date(y, m - 1, n).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year && { year: "numeric" }) }); }, today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, "0")).join("-"); };
const checked = () => "Filings checked " + new Date(made).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }).replaceAll(" ", "\u00a0");
const named = (t) => records.get(t)?.n ?? t, hue = (t) => `c${state.colours[t]}`, dashed = (t) => state.colours[t] > 2;

/** The companies and dates on show, worked out from what is chosen. */
function derive() {
  const who = state.who && records.has(state.who) ? [state.who] : state.list.filter((t) => state.on.includes(t) && records.has(t)), recs = who.map((t) => records.get(t)); if (!recs.length) return null;
  const tl = timeline(recs, state.per, state.own), n = tl.slots.length, [p, q] = state.range[state.per], b = Math.max(Math.min(1, n - 1), n - 1 - q), a = Math.max(0, Math.min(b - 1, n - 1 - p)), slots = tl.slots.slice(a, b + 1);
  return { recs, tl, n, a, b, slots, rest: tl.now >= a && tl.now <= b ? tl.now - a : slots.length - 1, bars: state.view === "bar" || slots.length === 1, drawn: new Map() };
}
const now = () => Math.min(hover ?? D.rest, D.slots.length - 1), xAt = (j) => (D.bars ? +(((j + 0.5) / D.slots.length) * 100).toFixed(2) : across(j, D.slots.length));
function drawn(m, large) { const k = m.id + (large ? "+" : ""); if (!D.drawn.has(k)) { const S = D.recs.map((r) => D.slots.map((s) => { const w = D.tl.window(r, s); return w ? m.of(r, w) : null; })); D.drawn.set(k, { S, k: scale(S, large ? 5 : 3) }); } return D.drawn.get(k); }
const say = (m, r, slot) => { const w = D.tl.window(r, slot), v = w ? m.of(r, w) : null; return v == null ? "–" : (m.rough(r, w) ? "≈" : "") + (m.say ?? table)(v); };
/** The dates under a chart: the start of each year, or both ends when no year starts in between. */
function marks() { const t = D.slots.map((s, j) => ({ at: xAt(j), name: D.tl.tick(s) })).filter((x) => x.name); return t.length ? t : D.slots.length === 1 ? [{ at: xAt(0), name: D.tl.name(D.slots[0]) }] : [{ at: 0, name: D.tl.name(D.slots[0]), end: "l" }, { at: 100, name: D.tl.name(D.slots.at(-1)), end: "r" }]; }

// ---- drawing ----
/** Replaces what an element holds only when it changed, keeping the keyboard where it was. */
function put(el, html) { if (el.was === html) return; const id = el.contains(document.activeElement) ? document.activeElement.id : ""; el.innerHTML = el.was = html; if (id) $(id)?.focus({ preventScroll: true }); }
const button = (id, on, inside, cls = "") => `<button type="button" id="${esc(id)}" aria-pressed="${on}" class="${cls}">${inside}</button>`, key = '<i class="key"></i>';
function side() {
  put($("companies"), state.list.map((t) => {
    const r = records.get(t), p = priceOf(t), { cap, rough } = r && p ? valuation(r, p[0], splits(t)) : {}, name = esc(named(t)), open = editing === t, came = typed(t) && quote(t);
    return `<div class="co ${hue(t)}" data-t="${esc(t)}">${button("on-" + t, state.on.includes(t), `<i class="box">${CHECK}</i><span><b>${name}</b><small>${cap ? (rough.includes("cap") ? "≈" : "") + usd(cap) + "<span> market value</span>" : esc(t)}</small></span>`, "tick")}<button type="button" id="price-${esc(t)}" class="price${p ? "" : " none"}" aria-expanded="${open}" aria-label="${name}: ${p ? `share price ${dollars(p[0])} on ${day(p[1])}. Change it` : "add a share price"}, or remove the company">${p ? `<b>${dollars(p[0])}</b><small>${day(p[1], false)}</small>` : "<b>Add price</b>"}</button>${open ? `<form class="edit" novalidate><label for="amount">${name} share price</label><div class="line"><input id="amount" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" value="${esc(draft)}"><button type="submit">Save</button></div><p class="err" role="alert"></p>${came ? `<button type="button" id="back">Use the ${day(came[1], false)} price, ${dollars(came[0])}</button>` : ""}<div class="also"><a href="https://finance.yahoo.com/quote/${encodeURIComponent(t.replace(".", "-"))}" target="_blank" rel="noopener">Look up today’s price</a><button type="button" id="remove">Remove ${name}</button></div></form>` : ""}</div>`;
  }).join(""));
  const full = state.list.length >= MOST; $("find").disabled = $("add").disabled = full; if (full) hint("Six companies is the most. Remove one to add another: click its price, then Remove."); else if (/^Six/.test($("hint").textContent)) hint("");
  const pick = (id, name, on) => button(id, on, `<span>${name}</span>${CHECK}`, "pick"), group = (name, inside) => `<div role="group" aria-label="${name}"><p>${name}</p>${inside}</div>`;
  put($("picks"), "<h2>Charts and tables</h2>" + [...new Set(METRICS.map((m) => m.group))].map((g) => group(g, METRICS.filter((m) => m.group === g).map((m) => pick("pick-" + m.id, m.name, state.shown.includes(m.id))).join(""))).join("") + group("Tables", TABLES.map(([id, name]) => pick("tab-" + id, name, state.tables.includes(id))).join("")));
}
function head() {
  const own = state.per !== "q", full = D && D.a === 0 && D.b === D.n - 1; $("who").hidden = state.list.length < 2; $("range").hidden = !D || D.n < 2; $("all").hidden = !D || full; $("own").hidden = !own || !D; $("own").setAttribute("aria-checked", state.own);
  put($("who"), button("who-all", !state.who, "Compare") + state.list.map((t) => button("who-" + t, state.who === t, key + esc(named(t)), hue(t))).join(""));
  const box = $("who"), tab = box.querySelector("[aria-pressed=true]"); if (box.seen !== tab.id + state.list) { box.seen = tab.id + state.list; if (tab.offsetLeft < box.scrollLeft || tab.offsetLeft + tab.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollLeft = tab.offsetLeft - 4; }
  put($("per"), [["a", "Annual"], ["q", "Quarterly"], ["y", "Year to date"]].map(([k, n]) => button("per-" + k, state.per === k, n)).join("")); put($("view"), [["line", "Lines"], ["bar", "Bars"], ["table", "Table"]].map(([k, n]) => button("view-" + k, state.view === k, n)).join(""));
  if (!D) return; const slots = D.tl.slots, end = Math.max(1, D.n - 1);
  for (const [id, v] of [["from", D.a], ["to", D.b]]) { const el = $(id); el.max = end; el.value = v; el.setAttribute("aria-valuetext", D.tl.name(slots[v])); } const span = document.querySelector("#range .span"); span.style.left = (D.a / end) * 100 + "%"; span.style.width = ((D.b - D.a) / end) * 100 + "%";
  put(document.querySelector("#range .years"), slots.map((s, i) => (D.tl.tick(s) ? `<span style="left:${(i / end) * 100}%">${D.tl.tick(s)}</span>` : "")).join(""));
}
/** "Jan–Mar 2024 and Jul–Sep 2026": the periods on show in which a company's sales step because it restated them. */
const steps = (r) => { const at = restated(r, D.tl).filter((s) => s > D.slots[0] && s <= D.slots.at(-1)).map((s) => D.tl.name(s).replace(/^Year/, "the year").replace(/^Fiscal/, "fiscal").replace(/ so far$/, "")); return { n: at.length, text: list(at) }; };
function lacking(m) {
  const { S } = drawn(m), none = D.recs.filter((_, i) => S[i].every((v) => v == null)), moved = m.id === "rev" ? D.recs.map((r) => ({ r, ...steps(r) })).filter((x) => x.n) : [], many = moved.length > 1 || moved[0]?.n > 1;
  return (none.length ? `<p class="none">Not available for ${esc(list(none.map((r) => r.n)))}.</p>` : "") + (moved.length ? `<p class="none">${esc(list(moved.map((x, i) => `${x.r.n} ${i ? "" : "restated its sales "}from ${x.text}`)))}, so the step${many ? "s" : ""} there ${many ? "are" : "is"} not growth or decline.</p>` : "");
}
function plot(m, large) {
  const { S, k } = drawn(m, large), n = D.slots.length; if (!k) return `<div class="plot empty">${lacking(m)}</div>`;
  const lines = k.ticks.map((v) => `<span class="g${v === 0 ? " z" : ""}" style="top:${k.y(v)}%"></span><span class="y" style="top:${k.y(v)}%">${m.axis(v)}</span>`).join(""), one = D.recs.length === 1, zero = k.y(0);
  const inside = D.bars ? S.map((v, i) => { const g = 100 / n, wide = (g * (n < 8 ? 0.68 : 0.8)) / S.length, from = (g - wide * S.length) / 2; return v.map((x, j) => (x == null ? "" : `<i class="bar ${hue(D.recs[i].t)}${x < 0 ? " neg" : ""}" data-t="${esc(D.recs[i].t)}" style="left:${(j * g + from + i * wide).toFixed(2)}%;width:${wide.toFixed(2)}%;top:${Math.min(k.y(x), zero)}%;height:${Math.abs(k.y(x) - zero).toFixed(2)}%"></i>`)).join(""); }).join("")
    : `<svg class="lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${one ? `<g>${`<path class="under ${hue(D.recs[0].t)}" d="${under(S[0], k.y, zero)}"/>`}</g>` : ""}${S.map((v, i) => `<path class="${hue(D.recs[i].t)}" data-t="${esc(D.recs[i].t)}" d="${path(v, k.y)}"/>`).join("")}</svg>`;
  const alt = `${m.name}${m.more ? ", " + m.more : ""}, ${D.tl.name(D.slots[0])} to ${D.tl.name(D.slots.at(-1))}. ` + D.recs.map((r) => `${r.n} ${say(m, r, D.slots[0])} to ${say(m, r, D.slots.at(-1))}`).join(", ");
  return `<div class="hold"><div class="plot${large && !D.bars ? " ends" : ""}${D.bars && n * S.length > 90 && !large ? " tight" : ""}"><div class="area" role="img" aria-label="${esc(alt)}"><div class="cross${D.bars ? " band" : ""}" hidden></div>${lines}${inside}<div class="marks"></div></div><div class="xs" aria-hidden="true">${marks().map((x) => `<span class="${x.end ?? ""}" style="left:${x.at}%">${esc(x.name)}</span>`).join("")}<span class="at" hidden></span></div></div>${lacking(m)}</div>`;
}
const chart = (m, large) => `<section class="card" data-m="${m.id}">${large ? "" : `<h3><button type="button" id="open-${m.id}" aria-label="Open ${m.name} large"><span style="color:inherit;font-weight:inherit">${m.name}${m.more ? ` <span>${m.more}</span>` : ""}</span>${LARGER}</button></h3>`}<div class="reads${D.recs.length === 1 ? " one" : ""}${state.who && !large ? " alone" : ""}" style="--n:${D.recs.length === 1 ? 1 : 3}"></div>${plot(m, large)}</section>`;
/** Rows of figures: one per company for each measure, one column per period. */
function sheet(ids, headed) {
  const head2 = (s) => esc(s).replace(/(\d{4}–)(?=\w)/, "$1<br>").replace(/ (?=\d{4}$|so far$)/, "<br>"), here = D.slots[now()];
  const rows = ids.map((id) => { const m = M.get(id), money = m.kind === "money" && id !== "eps"; return (headed ? `<tr class="m"><th scope="rowgroup">${m.name}${m.more ? ` ${m.more}` : ""}</th><td colspan="${D.slots.length}"></td></tr>` : "") + D.recs.map((r) => `<tr data-m="${id}" data-t="${esc(r.t)}" class="${hue(r.t)}"><th scope="row" data-v="${esc(`${r.n}, ${m.name.toLowerCase()}${money ? " ($ millions)" : ""}`)}">${key}${esc(r.n)}</th>${D.slots.map((s) => { const w = D.tl.window(r, s), v = w ? m.of(r, w) : null; return `<td${headed || s !== here ? "" : ' class="here"'} data-v="${v == null ? "" : m.kind === "money" ? +v.toFixed(3) : v.toFixed(1) + "%"}">${say(m, r, s)}</td>`; }).join("")}</tr>`).join(""); }).join("");
  return `<table class="sheet"><thead><tr><th data-v=""></th>${D.slots.map((s) => `<th scope="col" data-v="${esc(D.tl.name(s))}">${head2(D.tl.name(s))}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>`;
}
/** Puts a wide table in place and shows its latest columns, or stays where the person had scrolled to. */
function wide(el, html, sign) { const same = el.sign === sign, x = el.scrollLeft; put(el, html); el.sign = sign; const s = el.classList.contains("scroll") ? el : el.querySelector(".scroll"); if (s) columns(s); if (s && !same) s.scrollLeft = s.scrollWidth; else if (s && s === el) s.scrollLeft = x; if (s) cut(s); }
/** Shades the edge of a table whose earlier columns are scrolled out of sight. */
const cut = (s) => { s.classList.toggle("cut", s.scrollLeft > 2); if (s.clientWidth === s.fitted) s.atEnd = s.scrollLeft + s.clientWidth > s.scrollWidth - 2; };      // a table that has just changed width was moved by the browser, not by the person
/** Makes a wide table's columns fill the view exactly: half a figure at the edge could be misread. */
function columns(s) {
  const t = s.querySelector(".sheet"); s.fitted = s.clientWidth; if (!t) return; const [first, ...rest] = t.tHead.rows[0].cells; t.style.removeProperty("--w"); if (s.scrollWidth <= s.clientWidth) return;
  const side = first.getBoundingClientRect().width, room = s.clientWidth - side, most = Math.max(...rest.map((c) => c.getBoundingClientRect().width)); t.style.setProperty("--w", `${room / Math.max(1, Math.floor(room / most))}px`); s.style.scrollPaddingLeft = `${side}px`; if (s.atEnd) s.scrollLeft = s.scrollWidth;
}
const allColumns = () => document.querySelectorAll(".scroll").forEach(columns);
const dates = () => [state.per, state.own, D.a, D.b, D.n].join();
function charts() {
  const box = $("charts"), as = state.view === "table"; box.classList.toggle("table", as && !!D && state.shown.length > 0);
  if (!D) { const waiting = state.list.some((t) => state.on.includes(t) && !records.has(t)); $("when").textContent = waiting ? "Loading…" : "No company chosen"; $("note").textContent = ""; put(box, waiting ? "" : `<p class="blank">${state.list.length ? "Turn on a company in the list to see its figures." : "Add a company to see its figures."}</p>`); return; }
  if (!state.shown.length) put(box, '<p class="blank">Choose a chart from the list to show it here.</p>');
  else if (as) wide(box, `<div class="tools"><h3>Figures by period</h3><button type="button" class="copy">Copy table</button></div><div class="scroll" tabindex="0" role="region" aria-label="Figures by period">${sheet(state.shown, true)}</div>`, dates()); else put(box, state.shown.map((id) => chart(M.get(id))).join(""));
}
const WORTH = [["Market value", "cap", usd], ["Price to earnings", "pe", times], ["Price to sales", "ps", times], ["Free cash flow yield", "fcfy", (v) => pct(v, 1)], ["Revenue growth", "g", (v) => change(v)], ["Operating margin", "om", (v) => pct(v)], ["Cash minus debt", "net", usd], ["Buybacks and dividends", "ret", usd]];
/** A share split in whole shares: 1.05 new ones for one old are 20 turned into 21. */
function whole(n) { if (n < 1) return whole(1 / n).reverse(); for (let k = 1; k <= (n < 2 ? 40 : 2); k++) if (Math.abs(k * n - Math.round(k * n)) < k * (n < 2 ? 0.002 : 0.01 * n)) return [k, Math.round(k * n)]; return [1, Math.round(n)]; }
/** What happened to a company since its last report, in words: what the value figures allow for, and what is left out of them until later. */
function since(r, v) {
  const n = esc(r.n), all = splitSince(r, splits(r.t)), on = (k) => all.find((x) => x[1] === k)?.[0], left = on(0), odd = on(null), out = r.ads ? [`One listed share of ${n} stands for ${r.ads} ordinary shares.`] : [];
  for (const [d, k] of all) if (k) { const [old, now] = whole(k); out.push(`${n} turned ${old} share${old === 1 ? "" : "s"} into ${now} on ${day(d)}, after its last report.`); } if (out.length) out.push("The value figures allow for that.");
  if (r.others === "out") out.push(`${n} also has owners whose shares aren’t listed, and how many isn’t known here. Its market value, price to sales and free cash flow yield are left out.`); else if (r.others && v.cap) out.push(`${n} also has owners whose shares aren’t listed. Its market value counts those too.`);
  if (left) out.push(`A large part of ${n} left the company on ${day(left)}, but is still in its last report. Price to earnings, price to sales and free cash flow yield come back with the next one.`);
  else if (r.deal) out.push(`${n} reported a large purchase or sale on ${day(r.deal[0])}, which isn’t in its last report yet${v.waits === "count" ? ", and may have paid with new shares. Its market value, price to sales and free cash flow yield are left out until those are counted" : v.waits ? ", and has many more shares since. Price to sales and free cash flow yield come back with the next one" : ""}.`);
  if (odd) out.push(`The share price of ${n} changed so much on ${day(odd)} that its shares may have been split. Its market value and what depends on the price are left out until that is clear.`);
  return out.join(" ");
}
function worth() {
  const box = $("worth"); box.hidden = !D || !state.tables.includes("worth"); if (box.hidden) return; const V = D.recs.map((r) => valuation(r, priceOf(r.t)?.[0], splits(r.t))), when = new Set(D.recs.map((r) => priceOf(r.t)?.[1]).filter(Boolean)), most = WORTH.map(([, k]) => Math.max(...V.map((v) => v[k] ?? 0)));
  const notes = D.recs.map((r, i) => since(r, V[i])).filter(Boolean).map((x) => `<p>${x}</p>`).join("");
  const tell = (i, k, f) => (V[i][k] != null && V[i].rough.includes(k) ? "≈" : "") + f(V[i][k]);
  const meter = (v, i, m) => `<span class="meter ${hue(D.recs[i].t)}"><i style="width:${v > 0 && m > 0 ? ((v / m) * 100).toFixed(1) : 0}%"></i></span>`, narrow = box.clientWidth < 780;
  const body = narrow ? `<table class="turned${D.recs.length > 3 ? " many" : ""}"><thead><tr><th></th>${D.recs.map((r) => `<th scope="col">${esc(r.n)}</th>`).join("")}</tr></thead><tbody>${WORTH.map(([name, k, f]) => `<tr><th scope="row">${name}</th>${V.map((_, i) => `<td>${tell(i, k, f)}</td>`).join("")}</tr>`).join("")}</tbody></table>`
    : `<table><thead><tr><th scope="col">Company</th>${WORTH.map(([name]) => `<th scope="col">${name}</th>`).join("")}</tr></thead><tbody>${D.recs.map((r, i) => `<tr><th scope="row">${esc(r.n)}</th>${WORTH.map(([, k, f], j) => `<td>${tell(i, k, f)}${meter(V[i][k], i, most[j])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  put(box, `<div class="title"><h3>What you pay, and what you get for it</h3><p>Last 12 months, at ${when.size === 1 ? `the ${day([...when][0])} share price` : "the share prices in the company list"}</p></div><div class="scroll">${body}</div>${notes ? `<div class="foot">${notes}</div>` : ""}`);
}
function books() {
  const box = $("books"); box.hidden = !D || !state.tables.includes("books"); if (box.hidden) return; const r = D.recs.find((x) => x.t === state.bookOf) ?? D.recs[0], st = STATEMENTS.find((x) => x.id === state.book), slots = D.slots.filter((s) => D.tl.window(r, s)), name = (s) => describe([r], D.tl, s).title, two = (s) => esc(s).replace(/(\d{4}–)(?=\w)/, "$1<br>").replace(/ (?=\d{4}$|so far$)/, "<br>");
  const lines = st.lines.map((l) => ({ l, v: slots.map((s) => l.of(r, D.tl.window(r, s))) })), none = lines.filter((x) => x.v.every((v) => v == null)), kept = lines.filter((x) => !none.includes(x)); let rough = false;
  const rows = kept.map(({ l, v }) => `<tr${l.total ? ' class="sum"' : ""}><th scope="row">${l.name}</th>${v.map((x, i) => { const est = x != null && l.rough(r, D.tl.window(r, slots[i])); rough ||= est; return `<td data-v="${x == null ? "" : +x.toFixed(3)}">${est ? "≈" : ""}${(l.say ?? table)(x)}</td>`; }).join("")}</tr>`).join("");
  const report = r.r ? [`https://www.sec.gov/Archives/edgar/data/${+r.cik}/${r.r[0].replaceAll("-", "")}/${r.r[0]}-index.htm`, `Latest report, filed ${day(r.r[1])}`] : [`https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${+r.cik}&type=10-`, "Reports filed with the SEC"];
  wide(box, `<div class="title"><h3>Financial statements</h3><p>$ millions, except per share</p></div><div class="tools">${D.recs.length > 1 ? `<div class="seg" role="group" aria-label="Company">${D.recs.map((x) => button("of-" + x.t, x === r, key + esc(x.n), hue(x.t))).join("")}</div>` : ""}<div class="seg" role="group" aria-label="Statement">${STATEMENTS.map((x) => button("book-" + x.id, x === st, x.name)).join("")}</div><button type="button" class="copy">Copy table</button></div>
<div class="scroll" tabindex="0" role="region" aria-label="${esc(r.n)}, ${st.name.toLowerCase()}"><table class="sheet"><thead><tr><th data-v="${esc(`${r.n}, ${st.name.toLowerCase()} ($ millions)`)}"></th>${slots.map((s) => `<th scope="col" data-v="${esc(name(s))}">${two(name(s))}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>
<p class="foot"><a href="${esc(report[0])}" target="_blank" rel="noopener">${report[1]}</a>${none.length ? ` · Not available for ${esc(r.n)}: ${none.map((x) => x.l.name.toLowerCase()).join(", ")}` : ""}${rough ? " · ≈ marks an estimate" : ""}${st.id === "income" && steps(r).n ? ` · Sales restated from ${steps(r).text}` : ""}</p>`, [dates(), r.t].join());
}
/** Moves the figures, the dots and the heading to the period pointed at, or back to the latest. */
function mark() {
  if (!D) return; const j = now(), slot = D.slots[j], h = describe(D.recs, D.tl, slot), one = D.recs.length === 1; $("when").textContent = h.title; $("note").textContent = h.note; $("bignote").textContent = `${h.title}. ${h.note}`;
  for (const el of document.querySelectorAll("#charts .card, #bigchart .card")) {
    const m = M.get(el.dataset.m), { S, k } = drawn(m, !!el.closest("dialog"));
    el.querySelector(".reads").innerHTML = D.recs.map((r) => { const w = one && D.tl.window(r, slot), from = w ? yearOn(m, r, w) : ""; return `<div class="read ${hue(r.t)}" data-t="${esc(r.t)}"><span>${key}<span title="${esc(r.n)}">${esc(r.n)}</span></span><div><b>${say(m, r, slot)}</b>${from ? `<small>${from}</small>` : ""}</div></div>`; }).join("");
    const cross = el.querySelector(".cross"), at = el.querySelector(".at"); if (!cross) continue; cross.hidden = at.hidden = hover == null; cross.style.left = (D.bars ? xAt(j) - 50 / D.slots.length : xAt(j)) + "%"; if (D.bars) cross.style.width = 100 / D.slots.length + "%";
    at.textContent = h.title; at.className = "at" + (xAt(j) < 14 ? " l" : xAt(j) > 86 ? " r" : ""); at.style.left = Math.min(100, Math.max(0, xAt(j))) + "%"; const wide = cross.parentElement.clientWidth / 100; for (const x of at.parentElement.children) if (x !== at) x.style.visibility = hover != null && Math.abs(parseFloat(x.style.left) - xAt(j)) * wide < (at.className === "at" ? 72 : 122) ? "hidden" : "";
    el.querySelector(".marks").innerHTML = D.bars ? "" : D.recs.map((r, i) => (S[i][j] == null ? "" : `<i class="dot ${hue(r.t)}" data-t="${esc(r.t)}" style="left:${xAt(j)}%;top:${k.y(S[i][j])}%"></i>`)).join("");
  }
  if (big && hover == null) ends(); for (const td of document.querySelectorAll("#bigtable td.here")) td.classList.remove("here"); for (const tr of document.querySelectorAll("#bigtable tbody tr")) tr.cells[j + 1]?.classList.add("here");
}
/** How many charts fit side by side, and how tall they are. */
function fit() {
  const box = $("charts"), w = box.clientWidth, n = state.shown.length, most = w >= 1700 ? 4 : w >= 930 ? 3 : w >= 600 ? 2 : 1, cols = n === 4 ? (most === 3 ? 2 : most) : n === 2 ? Math.min(2, most) : Math.max(1, Math.min(n, most)); box.style.setProperty("--cols", cols); $("find").placeholder = innerWidth < 960 ? "Add a company" : "Name or ticker"; box.style.setProperty("--h", (cols === 1 ? (w < 600 ? 170 : 340) : cols === 2 ? (w < 760 ? 160 : 236) : 152) + "px"); if (big) ends();
}
function paint() { if (state.who && !state.list.includes(state.who)) state.who = null; D = derive(); side(); head(); fit(); charts(); worth(); books(); if (big && (!D || !state.shown.includes(big))) $("big").close(); else if (big) large(); mark(); }

// ---- one chart, large ----
function large() { const m = M.get(big); $("bigname").innerHTML = m.name + (m.more ? ` <span>${m.more}</span>` : ""); put($("bigchart"), chart(m, true)); wide($("bigtable"), sheet([big], false), dates() + big); }
/** Names at the right end of each line, moved apart where they would overlap. */
function ends() {
  const el = document.querySelector("#bigchart .plot.ends .area"); if (!el) return; el.querySelectorAll(".end").forEach((x) => x.remove()); const { S, k } = drawn(M.get(big), true), tall = el.clientHeight, last = S.map((v) => v.findLast((x) => x != null)), who = D.recs.map((_, i) => i).filter((i) => last[i] != null), at = spread(who.map((i) => (k.y(last[i]) / 100) * tall), 34, tall);
  el.insertAdjacentHTML("beforeend", who.map((i, x) => `<span class="end ${hue(D.recs[i].t)}" style="top:${at[x]}px">${key}<span>${esc(D.recs[i].n)}</span></span>`).join(""));
}
function open(id) { big = id; $("said").textContent = ""; hover = null; $("bigtable").sign = ""; if (!$("big").open) $("big").showModal(); large(); mark(); $("next").disabled = $("prev").disabled = state.shown.length < 2; }
const turn = (by) => { const s = state.shown, i = s.indexOf(big); open(s[(i + by + s.length) % s.length]); };
async function save() {
  const m = M.get(big), { S, k } = drawn(m, true), h = describe(D.recs, D.tl, D.slots[D.rest]), hex = (t) => getComputedStyle(document.querySelector(`#companies .${hue(t)}`)).getPropertyValue("--c").trim(), tell = (t) => ($("said").textContent = t); if (!k) return tell("There is nothing to save for this chart.");
  const list2 = marks(), canvas = await picture({ title: m.name, more: m.more, when: h.title, note: h.note, lines: D.recs.map((r, i) => ({ name: r.n, color: hex(r.t), dashed: dashed(r.t), values: S[i], text: say(m, r, D.slots[D.rest]) })), scale: k, axis: m.axis, marks: { list: list2, count: D.slots.length }, bars: D.bars, source: `Source: company reports filed with the U.S. Securities and Exchange Commission. ${checked()}.` });
  // toDataURL rather than toBlob, which can wait seconds for the browser to be idle
  const raw = atob(canvas.toDataURL("image/png").split(",")[1]), data = new Blob([Uint8Array.from(raw, (x) => x.charCodeAt(0))], { type: "image/png" }), filename = `${m.name}, ${h.title.replaceAll("–", "-")}.png`;
  try { if (downloads) await downloads.save({ filename, data }); else { const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(data), download: filename }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); } tell("Picture saved."); } catch { tell("The picture wasn’t saved."); }
}

// ---- adding, removing, prices, refreshing ----
let found = [], at = 0; const hint = (t) => ($("hint").textContent = t);
function offer(items, k = 0) { found = items; at = k; const box = $("found"); box.hidden = !items.length; $("find").setAttribute("aria-expanded", !!items.length); if (items.length) $("find").setAttribute("aria-activedescendant", "found-" + k); else $("find").removeAttribute("aria-activedescendant"); box.innerHTML = items.map(([t, n], i) => `<li role="option" id="found-${i}" data-t="${esc(t)}" aria-selected="${i === k}">${esc(n)} <span>${esc(t)}${state.list.includes(t) ? ", in your list" : ""}</span></li>`).join(""); }
async function look() {
  const typed = $("find").value; if (!typed.trim()) { offer([]); return hint(""); }
  let all; try { all = (await everyone()).companies; } catch { return hint("Couldn’t load the list of companies. Check the connection and try again."); } if ($("find").value !== typed) return; const r = search(all, typed); offer(r); hint(r.length ? "" : `No company found for “${typed.trim()}”. The list holds the ${all.length.toLocaleString("en-US")} largest companies on U.S. exchanges.`);
}
async function include([t, n]) {
  $("find").value = ""; offer([]); hint(""); if (state.list.includes(t)) return set({ on: [...state.on, t], who: state.who && t }); if (state.list.length >= MOST) return;
  hint(`Loading ${n}…`); try { if ((await load([t])).length) throw 0; } catch { return hint(`Couldn’t load ${n}. Check the connection and try again.`); } hint(""); set({ list: [...state.list, t], on: [...state.on, t], who: null });
}
function edit(t) { editing = editing === t ? null : t; draft = editing && priceOf(t) ? priceOf(t)[0].toFixed(priceOf(t)[0] < 1 ? 4 : 2) : ""; side(); if (editing) { $("amount").focus(); $("amount").select(); } else $("price-" + t)?.focus(); }
function takeBack() { const t = editing, { [t]: _, ...rest } = state.prices; editing = null; set({ prices: rest }); $("price-" + t)?.focus(); }
function keepPrice(form) {
  const t = editing, typed = form.querySelector("input").value.trim(), v = +typed.replace(/[$,\s]/g, ""); if (typed && !(v > 0 && v < 1e7)) { form.querySelector(".err").textContent = "Type a price such as 145.20."; return; }
  const { [t]: _, ...rest } = state.prices; editing = null; set({ prices: typed ? { ...rest, [t]: [v, today()] } : rest }); $("price-" + t)?.focus();
}
async function refresh() {
  const b = $("refresh"); if (b.disabled) return; b.disabled = true; b.classList.add("busy"); $("status").textContent = "Checking…"; let word;
  try { const [{ made: next }, news] = await Promise.all([everyone(true), quotes(true)]), missing = state.list.some((t) => !records.has(t)); if (next !== made || missing) await load(state.list, next !== made); if (next !== made || missing || news) { made = next; paint(); word = checked(); } else word = "Up to date. " + checked(); } catch { word = "Couldn’t check just now. " + (made ? checked() : ""); }
  b.disabled = false; b.classList.remove("busy"); $("status").textContent = word;
}
async function copy(b) {
  const rows = [...b.closest("section, #charts").querySelectorAll("table tr:not(.m)")].map((r) => [...r.cells].map((c) => c.dataset.v ?? c.innerText).join("\t")).join("\n") + "\n"; let done = false;
  try { await navigator.clipboard.writeText(rows); done = true; } catch { const a = Object.assign(document.createElement("textarea"), { value: rows }); document.body.append(a); a.select(); try { done = document.execCommand("copy"); } catch {} a.remove(); }
  b.textContent = done ? "Copied, paste into Excel" : "Couldn’t copy"; setTimeout(() => (b.textContent = "Copy table"), 2500);
}

// ---- clicks, keys, pointing ----
const on = { on: (t) => set({ on: flip(state.on, t), who: null }), price: edit, who: (t) => set({ who: t === "all" ? null : t }), per: (k) => set({ per: k }), view: (k) => set({ view: k }), pick: (id) => set({ shown: flip(state.shown, id) }), tab: (id) => set({ tables: flip(state.tables, id) }), open, of: (t) => set({ bookOf: t }), book: (id) => set({ book: id }) };
async function choose() { if (!$("find").value.trim()) return $("find").focus(); if (!found.length) await look(); if (found.length) include(found[at]); }
const press = { add: choose, fold: () => $("fold").setAttribute("aria-expanded", $("fold").getAttribute("aria-expanded") !== "true"), refresh, all: () => set({ range: { ...state.range, [state.per]: START.range[state.per] } }), own: () => set({ own: !state.own }), prev: () => turn(-1), next: () => turn(1), save, back: takeBack, close: () => $("big").close(), remove: () => { const t = editing; editing = null; set({ list: state.list.filter((x) => x !== t) }); $("find").focus(); },
  full: () => { const s = document.querySelector(".stage"); document.fullscreenElement ? document.exitFullscreen() : s.requestFullscreen().catch(() => ($("said").textContent = "Full screen isn’t available here.")); } };
Object.assign(press, sharing(() => ({ ...state, prices: Object.fromEntries(Object.entries(state.prices).filter(([t]) => typed(t))) }), named));
let touch = false;
document.addEventListener("click", (e) => {
  const b = e.target.closest("button"), i = b?.id.indexOf("-"); if (b?.matches(".copy")) return copy(b); if (b && press[b.id]) return press[b.id](); if (i > 0 && on[b.id.slice(0, i)]) return on[b.id.slice(0, i)](b.id.slice(i + 1));
  const card = e.target.closest("#charts .plot:not(.empty)"); if (card && !touch) open(card.closest(".card").dataset.m); if (e.target === $("big")) $("big").close();
});
document.addEventListener("submit", (e) => { e.preventDefault(); if (e.target.matches(".edit")) keepPrice(e.target); });
function point(e) {
  const p = e.target.closest?.(".plot:not(.empty)"); let j = null; if (p && D) { const r = p.querySelector(".area").getBoundingClientRect(), n = D.slots.length, x = (e.clientX - r.left) / r.width; j = Math.max(0, Math.min(n - 1, D.bars ? Math.floor(x * n) : Math.round(x * (n - 1)))); }
  if (j !== hover) { hover = j; mark(); }
}
document.addEventListener("pointermove", point); document.addEventListener("pointerdown", (e) => { touch = e.pointerType !== "mouse"; point(e); }); document.documentElement.addEventListener("mouseleave", () => { if (hover != null) { hover = null; mark(); } });
document.addEventListener("pointerover", (e) => { const t = touch ? null : e.target.closest?.(".read, .co")?.dataset.t; for (const x of document.querySelectorAll(".lines path[data-t], .bar, .dot")) x.classList.toggle("dim", !!t && D?.recs.length > 1 && D.recs.some((r) => r.t === t) && x.dataset.t !== t); });
for (const id of ["from", "to"]) $(id).addEventListener("input", () => { const n = D.n, a = +$("from").value, b = +$("to").value, r = id === "from" ? [n - 1 - Math.min(a, D.b - 1), state.range[state.per][1]] : [state.range[state.per][0], n - 1 - Math.max(b, D.a + 1)]; set({ range: { ...state.range, [state.per]: D.a === 0 && id === "to" ? [START.range[state.per][0], r[1]] : r } }); });
$("find").addEventListener("input", look); $("find").addEventListener("focus", () => everyone().catch(() => {})); $("find").addEventListener("blur", () => offer([]));
$("find").addEventListener("keydown", (e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { if (found.length) { e.preventDefault(); offer(found, (at + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length); } } else if (e.key === "Enter") { e.preventDefault(); choose(); } else if (e.key === "Escape") offer([]); });
for (const id of ["found", "add"]) $(id).addEventListener("mousedown", (e) => e.preventDefault());      // keeps the list open while it is clicked
 $("found").addEventListener("click", (e) => { const li = e.target.closest("li"); if (li) include(found[+li.id.slice(6)]); });
$("companies").addEventListener("input", (e) => { if (e.target.id === "amount") draft = e.target.value; }); $("companies").addEventListener("keydown", (e) => { if (e.key === "Escape" && editing) { e.stopPropagation(); edit(editing); } });
$("big").addEventListener("close", () => { const id = big; big = null; if (document.fullscreenElement) document.exitFullscreen(); put($("bigchart"), ""); put($("bigtable"), ""); hover = null; mark(); $("open-" + id)?.focus(); });
$("big").addEventListener("keydown", (e) => { if (e.target.closest(".scroll")) return; if (e.key === "ArrowRight") turn(1); if (e.key === "ArrowLeft") turn(-1); });
document.addEventListener("fullscreenchange", () => { $("full").querySelector("span").textContent = document.fullscreenElement ? "Exit full screen" : "Full screen"; ends(); }); $("full").hidden = !document.fullscreenEnabled;
document.addEventListener("scroll", (e) => e.target.classList?.contains("scroll") && cut(e.target), true);
const sizes = new ResizeObserver(() => { fit(); worth(); allColumns(); }); document.fonts.addEventListener("loadingdone", allColumns); sizes.observe(document.querySelector("main")); sizes.observe($("big"));

// ---- starting ----
/** Loads the companies on the list. One that has left the exchanges since leaves the list too. */
async function fill() {
  try { const gone = await load(state.list), many = gone.length > 1; if (gone.length) { state = clean({ ...state, list: state.list.filter((t) => !gone.includes(t)) }); if (!isLink(location.hash)) keep(); hint(`${list(gone)} ${many ? "are" : "is"} no longer in the figures, so ${many ? "they were" : "it was"} taken off your list.`); } } catch { hint("Some companies couldn’t be loaded. Check the connection, then press Refresh."); } paint();
}
async function boot(kept) {
  let saved = null; try { saved = JSON.parse(localStorage.getItem(KEY)); } catch {} state = kept?.state ? clean({ ...saved, ...kept.state }) : opened(saved, location.hash);
  try { [made] = await Promise.all([first(), quotes()]); } catch { side(); head(); $("when").textContent = "Couldn’t load the figures"; $("note").textContent = "Check the connection, then reload the page."; return; }
  $("status").textContent = checked(); paint(); await fill(); if (state.shown.includes(kept?.big) && D) open(kept.big);
  try { const n = (await everyone()).companies.length; $("many").textContent = $("many").textContent.replace(/^The largest/, `The ${n.toLocaleString("en-US")} largest`); } catch {}
}
addEventListener("hashchange", () => { if (isLink(location.hash)) { state = opened(state, location.hash); hover = editing = null; paint(); fill(); } });
$("share").hidden = !!window.claude;      // Claude puts its own button there
if (window.claude?.use) { $("save").hidden = true; window.claude.use("downloads").then((d) => { downloads = d; $("save").hidden = !d; }).catch(() => {}); }
const hot = window.claude?.hot; hot?.snapshot?.(() => ({ state, big })); if (hot?.ready) hot.ready(boot); else boot(hot?.data).then(() => { if (!window.claude) navigator.serviceWorker?.register("sw.js").catch(() => {}); });
