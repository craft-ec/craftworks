// THE WRAPPER: the only fixed code in an app's site. It fetches the LOADER from the loader's own site — a signed,
// versioned site: a new loader goes live there without touching this file or any app — and hands over.
//
// Everything is read from this machine's freenet node over plain HTTP, at /v1/contract/web/<site>/. How packages are
// fetched (racing their pieces) is the loader's. LOADER_SITE is filled in when the app is published.
const LOADER_SITE = "__LOADER_SITE__";
const t0 = performance.now();
const params = new URLSearchParams(location.search);
const web = id => new URL(`/v1/contract/web/${id}/`, location.href);

// THE LOADING SCREEN (index.html's `#boot`): what it says, and a failure to start. The loader takes it over.
const screen = document.getElementById("boot");
const say = (text, title = "") => {
  screen.querySelector(".b-say p").textContent = text;
  screen.querySelector(".b-say h2").textContent = title;
};
screen.querySelector("button").onclick = () => location.reload();

// THE LOG: one list for the whole page, the wrapper's steps first. `on` shows a listener every event, past and future.
const events = [];
const listeners = [];
const log = (step, detail = {}) => {
  const e = { t: Math.round(performance.now() - t0), step, ...detail };
  events.push(e);
  for (const f of listeners) f(e);
};
const on = f => {
  listeners.push(f);
  for (const e of events) f(e);
};
const hex = buf => [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, "0")).join("");

// A node answers 503 while it is still fetching a contract from the network ("Loading contract…"): that is "not yet",
// never an answer. So a 503 is asked again, saying what it waits for, until LOADING_LIMIT; then it fails by name.
// WANT (a sha256, hex): a body hashing otherwise is "not yet" too — the node still serves the version before (the
// loader's site arrives apart from the app's: 11-03, v454 ran on the runtime before it).
const LOADING_LIMIT = 120_000;
async function get(url, what, want = null) {
  const t = performance.now();
  for (let tries = 1; ; tries++) {
    // (ASKED OF THE NODE every time — revalidated, a 304 when unchanged: the node sends no cache-control, so a browser
    // reused the manifest by heuristic for a tenth of its age and ran the version before after a release; 10-30, k86-mls:
    // the node served the build just published, the page ran the one before for 5 min.)
    const r = await fetch(url, { cache: "no-cache" });
    const bytes = r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
    const got = bytes && want ? hex(await crypto.subtle.digest("SHA-256", bytes)) : null;
    if (bytes && (!want || got === want)) return { bytes, ms: Math.round(performance.now() - t) };
    const waited = Math.round(performance.now() - t);
    if (bytes && waited > LOADING_LIMIT) throw new Error(`${what}: the node serves ${got.slice(0, 12)}…, not ${want.slice(0, 12)}… after ${waited} ms`);
    if (!bytes && (r.status !== 503 || waited > LOADING_LIMIT)) throw new Error(`${what}: HTTP ${r.status} from ${url.pathname} after ${waited} ms`);
    log("waiting", { what: `${what}: ${bytes ? "the node serves the version before" : "the node is still fetching it"} (try ${tries})`, ms: waited });
    say(`Your node is still getting Craftworks from the network (${Math.round(waited / 1000)} s)…`);
    await new Promise(res => setTimeout(res, 1000));
  }
}

const importBytes = bytes => import(URL.createObjectURL(new Blob([bytes], { type: "text/javascript" })));

try {
  log("wrapper started", { what: location.pathname.split("/")[4]?.slice(0, 12) + "…" });
  const base = web(LOADER_SITE);
  // The app's manifest is this site's own file: publishing a new version of the app is a new version of this site.
  // (Asked for beside the loader, which needs nothing of it.)
  const asked = get(new URL("manifest.json", location.href), "manifest");
  asked.catch(() => {}); // (met where the loader reads it)
  const { bytes, ms } = await get(new URL("loader.js", base), "loader");
  log("loaded", { what: "loader", bytes: bytes.length, hash: hex(await crypto.subtle.digest("SHA-256", bytes)).slice(0, 12), ms });
  const loader = await importBytes(bytes);
  const manifest = () => asked;
  await loader.run({ t0, params, log, on, get, manifest, importBytes, loaderBase: base });
} catch (e) {
  log("FAILED", { what: e.message });
  say(e.message, "Craftworks could not start");
  screen.classList.add("failed");
}
