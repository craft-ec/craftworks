// THE RUNTIME's HELPERS (FOUNDATION §3, "THE FRAME RUNTIME"): what every package reads on its `ctx` to handle a
// failure, keep a cache, run a view's clock and draw a screen — ONE implementation, installed by the page's loader on the
// page's ctx and by an app's frame on its own (as a phone's UI frameworks are one library loaded into every app).
//
//   install(ctx, { handled(source, e) → kind, stateOf(kind) → read state, theme() → Promise<theme> })
export function install(ctx, { handled, stateOf, theme }) {
  const require = name => (name === "theme" ? theme() : ctx.require(name));
  //   A DECISION that must not act on "unknown" (a join, a removal, a claim, a copy) reads `.strict` instead: the same
  //   read, throwing its fault — the step stops rather than treat a failed read as an empty one (review 10-13: a failed
  //   `space.mine()` read as "no spaces" re-keyed every Drive file; a failed `directory.devices` wrote a ban with no
  //   nodes). Services read strict; views read total.
  // A COPY to the clipboard (the bar's Share): in the page, the clipboard itself; an app's frame has its own (`copy`:
  // through the host, on a gesture) and keeps it.
  ctx.copy ??= text => navigator.clipboard.writeText(String(text));
  // A FILE SAVED to the person's device (`theme.save`): the same two ways — a frame may start no download (12-28: Form's
  // CSV, a caption's file, a file in Drive or in a post: each pressed, and nothing came).
  ctx.save ??= async (name, blob) => (await require("theme")).save(name, blob);
  // PRINTED (`theme.print`): the same two ways (a frame's own `print()` is ignored by the browser).
  ctx.print ??= async (title, html, css) => (await require("theme")).print(title, html, css);
  // ONE READ STATE on what a read gives (FOUNDATION §2: unknown, absent, present, unreadable — `failed` for a read that
  // failed): `ctx.stated(value, state)` marks it (an object or a list, not enumerable), `ctx.least(states)` combines the
  // states of the parts a read is made of — the LEAST decided: any unknown → unknown (still arriving), else any
  // unreadable or failed → that, else present if any part holds something, else absent. The one mark and the one rule
  // (10-24: an `arriving` mark beside it, computed again at each layer, was dropped by one and drew "no posts").
  ctx.stated = (v, st) => (v && typeof v === "object" && st && Object.defineProperty(v, "state", { value: st, enumerable: false, configurable: true }), v);
  ctx.least = states => {
    const all = states.filter(Boolean);
    return all.find(x => x.s === "unknown") ?? all.find(x => x.s === "failed") ?? all.find(x => x.s === "unreadable") ?? all.find(x => x.s === "present") ?? all[0] ?? { s: "absent" };
  };
  ctx.total = (what, empty, read) =>
    Object.assign(
      (...args) =>
        Promise.resolve()
          .then(() => read(...args))
          .catch(e => {
            const kind = handled(what, e);
            const v = empty();
            return ctx.stated(v, { s: stateOf(kind), why: String(e?.message ?? e).slice(0, 120) });
          }),
      { strict: (...args) => Promise.resolve().then(() => read(...args)) },
    );
  ctx.background = (what, p) => Promise.resolve(p).catch(e => void handled(what, e));
  ctx.optional = (what, f, fallback) =>
    Promise.resolve()
      .then(() => (typeof f === "function" ? f() : f))
      .catch(e => (handled(what, e), typeof fallback === "function" ? fallback() : fallback));
  // A CLOCK FOR WHAT IS SHOWN (FOUNDATION §7.4): `ctx.every(el, ms, fn)` — `fn` every `ms` while `el` is on the page
  // (once it was), stopped when it leaves (or by the stop it returns); `el` null: the page's own. The ONE timer for a
  // view; background work is a lifecycle JOB (`lifecycle.job`). `tools/job-check.mjs` fails any other setInterval.
  ctx.every = (el, ms, fn) => {
    let shown = false;
    const t = setInterval(() => {
      if (el && !el.isConnected) return shown ? clearInterval(t) : undefined;
      shown = true;
      fn();
    }, ms);
    return () => clearInterval(t);
  };
  // A VIEW (FOUNDATION §3 `view`): ONE BEHAVIOUR for every screen, the app's own TEMPLATE. `ctx.view(el, { read, draw,
  // empty?, looks? })`: `read()` what the screen needs (a capability's total read carries its read state); `draw(data)`
  // the app's own elements. The view: the loading look while not read (after 300 ms — a quick screen never flickers);
  // the empty look only for an ANSWERED nothing (`empty(data)`, default: an empty list); "still arriving" for a read not
  // answered yet (it stays and redraws when it comes); a failure in its kind's words with Try again; and on every DATA
  // CHANGE (`craftworks:data`: a push, a write) read again and drawn again — only if what it read differs, and never
  // while the person is typing inside it (drawn once they leave the field). `looks: { loading, empty, notRead, failed }`:
  // the app's own (each `() => element` or text), the theme's by default. Returns `{ refresh(), stop() }`.
  // `{ render }` in place of `{ read, draw }`: a screen that builds itself in one step (its reads and its elements
  // interleaved) — built again on each data change, put in place only when what it built differs (the same rules).
  // `hold()`: true while the screen must not be drawn again (an editor open in it, focused or not) — as the typing.
  const reading = new Set();
  // IS WHAT A PERSON CAME FOR ON THE SCREEN in `root` (12-25: a page's cover goes when it is mounted; on a slow node its
  // app's list came 10 s later, and the reports said it was quick): something is drawn, nothing in it is loading, and
  // no view on it still waits for its first read.
  ctx.contentIn = root => {
    for (const v of reading) if (v.isConnected && root.contains(v)) return false;
    return !root.querySelector("[aria-busy=true], .cw-loading") && (/\S/.test(root.textContent) || !!root.querySelector("img, video, canvas, svg, input, textarea"));
  };
  ctx.view = (el, { read, draw, render = null, hold = () => false, empty = d => Array.isArray(d) && d.length === 0, looks = {} }) => {
    // (ON THE PAGE AND NOT DRAWN YET: what "its content is there" waits for — `ctx.contentIn`. Never an attribute: a
    // screen built again is compared by what it holds.)
    reading.add(el);
    if (render) ((read = render), (draw = n => n), (empty = () => false));
    let seen = null; // what was last drawn (its JSON), so an unchanged read draws nothing
    let drawnN = null; // how many entries the drawn list had (a list), so an arriving re-read never shows fewer
    let running = null;
    let again = false;
    let stopped = false;
    let placed = false; // it was on the page once (or never came within the wait below)
    let retryIn = 0; // (a read still arriving: read again after this long, doubling)
    let retryT = null;
    const look = async (k, text, act = null) => {
      const own = looks[k];
      if (typeof own === "function") return own();
      const theme = await require("theme");
      if (k === "loading") return theme.loading(own ?? text);
      return theme.state(own ?? text, { failed: k === "failed", act });
    };
    const attached = () =>
      new Promise(done => {
        const t0 = performance.now();
        const tick = () => (stopped ? done(false) : el.isConnected ? done(true) : performance.now() - t0 > 15000 ? ((placed = true), done(false)) : setTimeout(tick, 30));
        tick();
      });
    const typing = () => {
      if (hold()) return true;
      const a = document.activeElement;
      return !!a && el.contains(a) && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
    };
    // CHANGED WHILE THEY TYPE: drawn once they stop (looked at twice a second; `focusout` says it sooner), and NOT read
    // again before that. (12-25: read again at once, for as long as they typed: a page with its answer at hand never came
    // back from it, and froze.)
    let freeT = null;
    const whenFree = () => (clearTimeout(freeT), void (freeT = setTimeout(() => ((freeT = null), !stopped && el.isConnected && (typing() ? whenFree() : refresh())), 500)));
    const once = async () => {
      const slow = setTimeout(async () => !seen && el.replaceChildren(await look("loading", "Loading…")), 300);
      let data;
      try {
        data = await read();
      } catch (e) {
        clearTimeout(slow);
        if (!(seen && (e?.kind === "not-yet" || e?.kind === "transient"))) seen = null;
        // STILL ARRIVING (`not-yet`, a transient fault): said so, and READ AGAIN by itself — 2 s, 4 s … at most 60 s —
        // until it answers (10-22: an arriving read drawn as a failure with "Try again" and never read again: a list
        // stayed empty beside the same list, drawn again, full).
        if (e?.kind === "not-yet" || e?.kind === "transient") {
          retryIn = Math.min(60000, retryIn ? retryIn * 2 : 2000);
          clearTimeout(retryT);
          retryT = setTimeout(() => el.isConnected && !stopped && refresh(), retryIn);
          // WHAT IS SHOWN STAYS (10-23, owner: "if it show the first time, why it hide and show again?"): a re-read
          // still arriving never takes away what was drawn; it is drawn again once it answers.
          if (seen) return;
          return el.replaceChildren(await look("notRead", "Still arriving…"));
        }
        const b = Object.assign(document.createElement("button"), { type: "button", className: "cw-btn", textContent: "Try again", onclick: () => refresh() });
        const said = await look("failed", ctx.say(e), b);
        reading.delete(el);
        return el.replaceChildren(said, ...(said.contains(b) ? [] : [b]));
      }
      clearTimeout(slow);
      // WHAT IS READ SO FAR, STILL ARRIVING (its state unknown — `ctx.stated`): drawn, and read again by itself the same
      // way — until it is the whole answer.
      const arriving = data?.state?.s === "unknown";
      if (arriving) {
        retryIn = Math.min(60000, retryIn ? retryIn * 2 : 2000);
        clearTimeout(retryT);
        retryT = setTimeout(() => el.isConnected && !stopped && refresh(), retryIn);
      } else retryIn = 0;
      // NOT ON THE PAGE YET (10-23): a screen built before it is put in place — its read answered first (held data: 0 ms)
      // — waits to be put there, then draws. Before, the answer was dropped as if the screen had closed, and nothing
      // drew it until some later data change (measured on fx: a space's Board shown 11–41 s after coming back to it).
      if (!stopped && !el.isConnected && !(await attached())) return;
      if (stopped || !el.isConnected) return;
      placed = true;
      reading.delete(el);
      // (Still arriving and holding FEWER entries than the list on screen: what is shown stays until it answers.)
      if (arriving && seen && Array.isArray(data) && drawnN != null && data.length < drawnN) return;
      const st = data?.state?.s;
      const key = (() => {
        try {
          if (data instanceof Node) return data.outerHTML ?? data.textContent; // (a built screen: as it reads)
          return JSON.stringify([st ?? null, data?.state?.more ?? null, data?.state?.page ?? null, !!data?.state?.arriving, data]); // (a list's next page, `feed-bar`: even one that added nothing)
        } catch {
          return String(Math.random());
        }
      })();
      if (key === seen) return;
      if (typing()) return whenFree(); // drawn when they leave the field
      seen = key;
      if (st === "unknown" && empty(data)) return el.replaceChildren(await look("notRead", "Still arriving…"));
      if (st === "failed") return el.replaceChildren(await look("failed", data.state.why ?? "Could not be read"));
      if (empty(data)) return el.replaceChildren(await look("empty", "Nothing here yet."));
      drawnN = Array.isArray(data) ? data.length : null;
      const out = await draw(data);
      if (out instanceof Node && out !== el) el.replaceChildren(out);
    };
    const refresh = () => {
      if (stopped) return Promise.resolve();
      if (running) return void (again = true), running;
      running = once()
        .catch(e => handled("view", e))
        .finally(() => ((running = null), again && !stopped && ((again = false), refresh())));
      return running;
    };
    // (Off the page it has closed — not while it is still being built: data that came then ended it, and it stayed blank;
    // 12-25, a playlist opened by its link.)
    const onData = () => ((placed ||= el.isConnected), el.isConnected || !placed ? refresh() : stop());
    const onLeave = () => freeT && setTimeout(() => typing() || (clearTimeout(freeT), (freeT = null), refresh()), 0); // (after focus has moved)
    addEventListener("craftworks:data", onData);
    el.addEventListener("focusout", onLeave);
    const stop = () => ((stopped = true), clearTimeout(retryT), clearTimeout(freeT), removeEventListener("craftworks:data", onData), el.removeEventListener("focusout", onLeave));
    refresh();
    return { refresh, stop };
  };
  // A CACHE that never holds a failure (FOUNDATION §2 R4): `ctx.cache(map, key, make, fallback?)` — the promise kept
  // while it is wanted; one that FAILS leaves the map at once (asked for again, it is made again) and answers with
  // `fallback` if one is given (a view's empty), else its fault. One implementation for every per-page cache.
  ctx.cache = (map, key, make, ...fallback) => {
    if (map.has(key)) return map.get(key);
    const p = Promise.resolve()
      .then(make)
      .catch(e => {
        if (map.get(key) === p) map.delete(key);
        if (!fallback.length) return Promise.reject(e);
        handled(`cache: ${String(key).slice(0, 40)}`, e);
        return typeof fallback[0] === "function" ? fallback[0]() : fallback[0];
      });
    map.set(key, p);
    return p;
  };
  // A HELD READ of something made from followed contracts (a list over many spaces): `ctx.held(make)` → `ask()`. The
  // first ask waits for it; after, the value last made is given AT ONCE and made again behind it when a followed contract
  // changed since (`craftworks:data`: a push, a write) or it is still arriving (its state `unknown`). Never on a clock
  // (FOUNDATION R5); a failure is not held (R4) — the value before it stays.
  ctx.held = make => {
    let value = null;
    let making = null;
    let changed = false;
    addEventListener("craftworks:data", () => (changed = true));
    const again = () => (making ??= Promise.resolve().then(make).then(v => (value = v)).finally(() => (making = null)));
    return () => {
      if (!value) return again();
      if (changed || value.state?.s === "unknown") {
        changed = false;
        ctx.background("held: made again", again());
      }
      return Promise.resolve(value);
    };
  };
}
