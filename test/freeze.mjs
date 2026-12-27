// Keeps a copy of the figures for the tests, which must not change when new quarters come in. usage: node test/freeze.mjs
import fs from "node:fs";
const FROM = new URL("../site/data/", import.meta.url), TO = new URL("./figures/", import.meta.url), NAMED = ["HON", "NFLX", "PM", "BRK.B", "TSLA", "JPM"], read = (f) => fs.readFileSync(new URL(f, FROM), "utf8");
fs.mkdirSync(TO, { recursive: true }); const where = new Map(JSON.parse(read("index.json")).companies.map((c) => [c[0], c[2]])); for (const f of ["index.json", "start.json", "c00.json"]) fs.writeFileSync(new URL(f, TO), read(f));
for (const k of new Set(NAMED.map((t) => where.get(t)))) if (k) { const f = `c${String(k).padStart(2, "0")}.json`, part = JSON.parse(read(f)); fs.writeFileSync(new URL(f, TO), JSON.stringify(Object.fromEntries(Object.entries(part).filter(([t]) => NAMED.includes(t))))); }
console.log(fs.readdirSync(TO).join(" "));
