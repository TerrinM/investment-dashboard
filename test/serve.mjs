// A tiny web server for trying the page. usage: node test/serve.mjs [port]
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const SITE = fileURLToPath(new URL("../site/", import.meta.url)), FROZEN = fileURLToPath(new URL("./figures/", import.meta.url)), TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
/** Shows the frozen figures, or the real ones when run by hand. swap: { "data/index.json": text | 404 } answers in place of the files, for tests. */
export const serve = (port = 0, swap = {}, figures = FROZEN) => new Promise((ok) => {
  const server = http.createServer((q, a) => {
    const name = decodeURIComponent(q.url.split("?")[0]).replace(/^\/+/, "") || "index.html", file = name.startsWith("data/") ? path.join(figures, path.normalize("/" + name.slice(5))) : path.join(SITE, path.normalize("/" + name)), other = swap[name];
    if (other === 404 || (other == null && !fs.existsSync(file))) { a.writeHead(404).end(); return; } a.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-cache" }).end(other ?? fs.readFileSync(file));
  }).listen(port, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${server.address().port}/`, swap, close: () => server.close() }));
});
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log((await serve(+process.argv[2] || 8000, {}, path.join(SITE, "data"))).url);
