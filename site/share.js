// Sharing the dashboard by link, and installing it as an app.
import { linked, toLink } from "./choices.js"; import { list } from "./periods.js";
const $ = (id) => document.getElementById(id);

/** How to install it by hand, in the words each browser uses. agent: the browser's own description; fingers: how many touches the screen feels at once. */
export function how(agent, fingers) {
  if (/iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && fingers > 1)) return "Open your browser’s Share menu and choose Add to Home Screen.";
  if (/Android/.test(agent)) return "Open your browser’s menu and choose Add to Home screen.";
  if (/Macintosh/.test(agent) && /Version\/\S+ Safari/.test(agent)) return "In Safari, open the File menu and choose Add to Dock.";
  return "In Chrome or Edge, click the install button at the right end of the address bar.";
}

/** The Share panel. now(): what is chosen; named(t): a company's name. Gives back what each of its buttons does. */
export function sharing(now, named) {
  let offer = null; const box = $("give"), link = $("link");      // offer: the browser's own way to install, once it has one
  const install = (text) => { $("get").hidden = !offer; $("how").textContent = text ?? (offer ? "" : how(navigator.userAgent, navigator.maxTouchPoints) + " ") + "It gets its own icon and still opens without a connection."; };
  install(); $("install").hidden = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; $("send").hidden = !navigator.share;
  addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); offer = e; install(); }); addEventListener("appinstalled", () => { offer = null; install("Installed. Open it from its own icon."); });
  box.addEventListener("click", (e) => e.target === box && box.close()); link.addEventListener("focus", () => link.select());
  return {
    share() {
      const s = now(), on = s.who ? [s.who] : linked(s), typed = linked(s).some((t) => s.prices[t]); link.value = new URL("./", location) + "#" + toLink(s); $("copylink").textContent = "Copy link";
      $("opens").textContent = `Anyone with this link can open the dashboard, with nothing to install and no account. ${on.length ? `It opens on ${list(on.map(named))}, the way you see ${on.length > 1 ? "them" : "it"} now${typed ? ", with the share prices you typed" : ""}.` : ""}`; box.showModal();
    },
    leave: () => box.close(),
    async copylink() { let done = false; try { await navigator.clipboard.writeText(link.value); done = true; } catch { link.select(); try { done = document.execCommand("copy"); } catch {} } $("copylink").textContent = done ? "Copied" : "Couldn’t copy"; },
    async send() { try { await navigator.share({ title: document.title, url: link.value }); } catch {} },
    async get() { const e = offer; offer = null; install(); await e?.prompt(); },
  };
}
