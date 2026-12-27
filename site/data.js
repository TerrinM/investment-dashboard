// Loads figures from the data folder beside this page.
export const records = new Map(); let index = null, market = null;
const get = async (file, fresh) => { const r = await fetch("data/" + file, { cache: fresh ? "no-store" : "no-cache" }); if (!r.ok) throw new Error(`${file}: ${r.status}`); return r.json(); };
/** The companies shown at first. Gives back when the filings were last checked. */
export async function first() { const s = await get("start.json"); for (const [t, r] of Object.entries(s.companies)) records.set(t, r); return s.made; }
/** Brings in the latest share prices; without them the page works all the same. Gives back whether they are of another day than before. */
export async function quotes(fresh) { try { const next = await get("prices.json", fresh), news = next.day !== market?.day; market = next; return news; } catch { return false; } }
/** The share price that came in by itself, and its day; null if there is none. */
export const quote = (t) => { const x = market?.prices?.[t]; return x == null ? null : Array.isArray(x) ? x : [x, market.day]; };
export const splits = (t) => market?.splits?.[t];
/** Every company there is: { made, companies: [ticker, name, file number, other words][] }. */
export function everyone(fresh) { if (!index || fresh) { const next = get("index.json", fresh); index = next; next.catch(() => { if (index === next) index = null; }); } return index; }
/** Loads the companies not loaded yet, or all of them again. Changes nothing if a file fails. Gives back tickers that no longer exist. */
export async function load(tickers, fresh) {
  const want = tickers.filter((t) => fresh || !records.has(t)); if (!want.length) return []; const gone = await take(want, fresh); if (!gone.length || fresh) return gone;
  await everyone(true); return take(gone, true);      // the files may have changed since this page read the list
}
async function take(want, fresh) {
  const { companies } = await everyone(), where = new Map(companies.map((c) => [c[0], c[2]])), files = new Map(), got = new Map();
  await Promise.all(want.map(async (t) => { const k = where.get(t); if (k == null) return; if (!files.has(k)) files.set(k, get(`c${String(k).padStart(2, "0")}.json`, fresh)); const r = (await files.get(k))[t]; if (r) got.set(t, r); }));
  for (const [t, r] of got) records.set(t, r); return want.filter((t) => !got.has(t));
}
