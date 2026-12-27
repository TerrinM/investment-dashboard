// What a phone or computer needs to install the dashboard as an app.
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import { how } from "../site/share.js";
const SITE = new URL("../site/", import.meta.url), read = (f) => fs.readFileSync(new URL(f, SITE)), size = (f) => { const b = read(f); assert.equal(b.toString("latin1", 1, 4), "PNG", f); return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`; };

test("the app's description names pictures that are there, in the sizes it says", () => {
  const m = JSON.parse(read("app.webmanifest")); assert.equal(m.display, "standalone"); assert.equal(m.start_url, "./"); assert.equal(m.scope, "./"); assert.ok(m.short_name.length <= 12, "a longer name is cut off under an icon");
  for (const i of [...m.icons, ...m.screenshots]) if (i.type === "image/png") assert.equal(size(i.src), i.sizes, i.src); for (const s of ["192x192", "512x512"]) assert.ok(m.icons.some((i) => i.sizes === s && i.type === "image/png"), s); assert.ok(m.icons.some((i) => i.purpose === "maskable")); assert.equal(size("apple-touch-icon.png"), "180x180"); assert.equal(size("preview.png"), "1200x630");
});
test("everything the page loads by itself is kept for opening without a connection", () => {
  const kept = [...read("sw.js").toString().match(/KEPT = \[([^\]]*)\]/)[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]), files = fs.readdirSync(SITE, { recursive: true }).map(String).filter((f) => /\.(js|css|woff2|webmanifest|svg)$/.test(f) && f !== "sw.js");
  assert.deepEqual(kept.filter((f) => !f.startsWith("data/") && f !== "./").sort(), files.sort()); assert.ok(kept.includes("./") && kept.includes("data/start.json") && kept.includes("data/index.json") && kept.includes("data/prices.json"));
});
test("the page asks for all its programs at once, which opens it faster on a weak signal", () => { const early = [...read("index.html").toString().matchAll(/modulepreload" href="([^"]+)"/g)].map((x) => x[1]); assert.deepEqual(early.sort(), fs.readdirSync(SITE).filter((f) => f.endsWith(".js") && f !== "sw.js").sort()); });
test("the page's own files are all there, and nothing comes from elsewhere", () => {
  const html = read("index.html").toString(), css = read("style.css").toString(); for (const [, f] of html.replace(/<a [^>]*>/g, "").matchAll(/(?:href|src)="([^"#]+)"/g)) assert.ok(fs.existsSync(new URL(f, SITE)), f); for (const [, f] of css.matchAll(/url\(([^)]+)\)/g)) assert.ok(fs.existsSync(new URL(f, SITE)), f); assert.doesNotMatch(html.replace(/<a [^>]*>/g, "") + css, /(?:src|href)="https?:|url\(["']?https?:/);
});
test("how to install it, in the words each browser uses", () => {
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1", mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15", chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36", android = "Mozilla/5.0 (Android 16; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0";
  assert.match(how(iphone, 5), /Share menu and choose Add to Home Screen/); assert.match(how(mac, 5), /Add to Home Screen/, "an iPad says it is a Mac"); assert.match(how(mac, 0), /File menu and choose Add to Dock/); assert.match(how(android, 5), /menu and choose Add to Home screen/); assert.match(how(chrome, 0), /Chrome or Edge, click the install button/); assert.match(how(chrome.replace("Windows NT 10.0; Win64; x64", "Macintosh; Intel Mac OS X 10_15_7"), 0), /Chrome or Edge/);
});
