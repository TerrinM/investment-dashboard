// Which periods can be shown for a set of companies, and what to call them.
// A "slot" is a calendar quarter (year * 4 + 0..3), or a fiscal year number when each company's own year is used.
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], DAY = 864e5;
const at = (d) => { const [y, m, n] = d.split("-").map(Number); return { m: y * 12 + m - 1, n }; };
const month = (m) => MON[m % 12], year = (m) => Math.floor(m / 12);
const range = (a, b) => (a === b ? `${month(a)} ${year(a)}` : year(a) === year(b) ? `${month(a)}–${month(b)} ${year(b)}` : `${month(a)} ${year(a)}–${month(b)} ${year(b)}`);
const endMonth = (d) => { const x = at(d); return x.n <= 10 ? x.m - 1 : x.m; };
/** "Aug–Oct 2026": the n months up to the day a period really ended. */
export const months = (end, n) => { const b = endMonth(end); return range(b - n + 1, b); };
/** The months a company's own figures cover. */
export function covers(r, w) {
  const b = endMonth(r.e[w.at(-1)]), prev = r.e[w[0] - 1]; if (!prev) return range(b - 3 * w.length + 1, b);
  const s = at(new Date(Date.parse(prev) + DAY).toISOString().slice(0, 10)); return range(s.n >= 20 ? s.m + 1 : s.m, b);
}
const filled = (r, i) => i >= 0 && i < r.e.length && (r.v.ni?.[i] != null || r.v.rev?.[i] != null);
const filedYear = (r, w) => { const f = r.f0 + w[0]; return w.length === 4 && f % 4 === 0 && ["rev", "ni"].some((k) => r.y?.[k]?.[f / 4] != null); };
/** Every quarter of a window has figures, or the annual report gives the year as a whole. */
const complete = (r, w) => w.every((i) => filled(r, i)) || filedYear(r, w);
export const lastQuarter = (r) => { let i = r.e.length - 1; while (i > 0 && !filled(r, i)) i--; return i; };

/** mode: "q" quarters, "a" years, "y" year to date. own: each company's fiscal year instead of lined-up calendar months. */
export function timeline(recs, mode, own = false) {
  if (mode === "q") own = false;
  const last = new Map(recs.map((r) => [r, lastQuarter(r)])), newest = Math.max(...recs.map((r) => r.s0 + last.get(r)));
  const current = recs.filter((r) => r.s0 + last.get(r) >= newest - 2), all = (r, a, b) => { if (a < 0 || b > last.get(r)) return null; const w = Array.from({ length: b - a + 1 }, (_, k) => a + k); return w.some((i) => filled(r, i)) || filedYear(r, w) ? w : null; };
  let slots, window, name, tick;
  const five = (z, by) => [4, 3, 2, 1, 0].map((k) => z - by * k), quarterEnd = (s) => Math.floor(s / 4) * 12 + (s % 4) * 3 + 2;
  if (mode === "q") {
    slots = Array.from({ length: 20 }, (_, k) => newest - 19 + k); window = (r, s) => (filled(r, s - r.s0) ? [s - r.s0] : null);
    name = (s) => range(quarterEnd(s) - 2, quarterEnd(s)); tick = (s) => (s % 4 === 0 ? String(s / 4) : "");
  } else if (!own) {
    const z = Math.min(...current.map((r) => r.s0 + last.get(r))), n = mode === "a" ? 3 : z % 4;
    slots = five(z, 4); window = (r, s) => all(r, s - n - r.s0, s - r.s0); tick = (s) => String(Math.floor(s / 4));
    name = (s) => (mode === "a" ? `Year to ${month(quarterEnd(s))} ${Math.floor(s / 4)}` : range(quarterEnd(s) - 3 * n - 2, quarterEnd(s)));
  } else {
    const f = (r) => r.f0 + last.get(r), done = (r) => (mode === "y" || f(r) % 4 === 3 ? Math.floor(f(r) / 4) : Math.floor(f(r) / 4) - 1);
    slots = five(Math.max(...current.map(done)), 1); window = (r, y) => all(r, y * 4 - r.f0, y * 4 - r.f0 + (mode === "a" ? 3 : f(r) % 4)); tick = (y) => "FY" + String(y).slice(2);
    name = (y) => `Fiscal ${y}` + (mode === "y" ? " so far" : "");
  }
  while (slots.length > 1 && recs.every((r) => !window(r, slots[0]))) slots.shift();
  let now = slots.length - 1; while (now > 0 && recs.filter((r) => window(r, slots[now])).length * 2 < recs.length) now--;
  return { mode, own, slots, now, window, name, tick };
}

/** "Microsoft, Apple and Nvidia" */
export const list = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a.at(-1)), of = (n) => n + (/s$/.test(n) ? "’" : "’s");
/** The heading for a period, and a line that says whose months differ or are missing. */
export function describe(recs, tl, slot) {
  const full = (r, s) => { const w = tl.window(r, s); return !!w && complete(r, w); }, has = recs.filter((r) => tl.window(r, slot)), none = recs.filter((r) => !full(r, slot)), kind = { q: "quarter", a: "year", y: "year to date" }[tl.mode], notes = [];
  const label = (r) => { const w = tl.window(r, slot); return tl.mode === "a" ? `Year to ${range(endMonth(r.e[w.at(-1)]), endMonth(r.e[w.at(-1)]))}` : covers(r, w); };
  let title = tl.name(slot);
  if (slot === tl.slots[tl.now]) notes.push(`Latest ${kind}.`);
  if (tl.own) { if (has.length) notes.push(list(has.map((r, i) => of(r.n) + (i ? " " : tl.mode === "a" ? " ended " : " covers ") + (tl.mode === "a" ? label(r).slice(8) : label(r)))) + "."); } else {
    const by = new Map(); for (const r of has) (by.get(label(r)) ?? by.set(label(r), []).get(label(r))).push(r.n);
    if (by.size && !by.has(title)) title = [...by].sort((a, b) => b[1].length - a[1].length)[0][0];
    for (const [l, n] of by) if (l !== title) notes.push(`${list(n.map(of))} ${n.length > 1 ? "are" : "is"} ${tl.mode === "a" ? "the y" + l.slice(1) : l}.`);
  }
  const later = (r) => tl.slots.some((x) => x > slot && full(r, x)), sooner = (r) => tl.slots.some((x) => x < slot && full(r, x)), names = (f) => list(none.filter(f).map((r) => r.n));
  const late = names((r) => !later(r)), early = names((r) => later(r) && !sooner(r)), gap = names((r) => later(r) && sooner(r));
  if (late) notes.push(`No figures yet for ${late}.`);
  if (early) notes.push(`No figures this far back for ${early}.`);
  if (gap) notes.push(`Some figures are missing for ${gap}.`);
  return { title, note: notes.join(" ") };
}
