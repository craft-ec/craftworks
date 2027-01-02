// WHERE, a capability: the ONE answer every app asks of its address — whose items it shows, how they are read, how
// its links stay there, and its standard tabs — so every app behaves the same for free:
//   YOURS      `#/<app>`                 your personal space (yours to change)
//   A SPACE's  `#/s/<space>/<app>`       a shared space you are in (its policies say what you may do)
//   A PERSON's `#/<app>/u/<did>`         someone's personal space, from outside (read only: what they let you read)
//   DISCOVER   `#/discover/<app>`        the public network — your space's Discover tab (read only)
// Its read is the ONE items read for that place (`items`: access control and privacy decide what loads); its tabs are
// the same in every app (Home, yours, Find spaces), the app's own after them.
//
//   const where = await ctx.require("where");
//   const at = await where.of({ kind: "note", app: "note", yours: "Your notes" })
//   at.who            // "mine" | "space" | "person" | "discover"
//   at.saved          // your SAVED of this app (`#/<app>/saved`: what you saved, any place) — every app has it
//   at.shared         // SHARED with chosen people (`#/<app>/shared`: `share`'s item groups) — every app has it
//   at.others         // someone else's (a person's, Discover's): read only
//   at.space  at.person  at.me
//   at.title          // the place's name, for a page's head ("Your notes", a space's, a person's, "Saved"…)
//   at.sub            // the rest of the address, after the place (`f/Photos`, `p/<ref>`)
//   at.href(sub)      // a link that stays in this place
//   await at.read({ kinds, sort, window, whole })   // its items (whole: every one, not a list's window)
//   at.tabs(extra, { yoursOn, before, create })   // the header's tabs, in every app's ONE order: `before` (views
//                                 // ahead of yours), Yours, the extras, Saved, Discover — then `create` ("＋ …"),
//                                 // always last and shown wherever the tabs are (Saved, Discover too): it makes yours
//   where.spacesPage(host, app)   // FIND SPACES: the public spaces that have the app (the loader draws it)
//   where.personOf()  // the person whose space is open, else null
//   where.key()       // the address as a key (an app redraws when it changes)
//   where.onMove(el, draw)   // the app drawn again for each new address of its own, while `el` is on the page
//   where.missing(text)  // an item that is not there, said (a visitor: that it may be private, and Log in)
//   where.opening(build) // an item opened by its address: its page, or "still looking" until every place it may be in answered
//   where.unread(sp, { table }) // an empty page: what is there and cannot be opened here, said (null: nothing such)
//   where.arriving(sp) // a space just joined, its keys still on their way: the line that says so (null: nothing awaited)
//   where.notListed() // a space that is not on the public list, said (its page looks on by itself)
//   where.placeKey()  // the PLACE as a key (yours, a space, a person, Discover): another place, the app opened afresh
export async function start(ctx) {
  const { Fault } = await ctx.require("fault");
  const [space, items, roles] = await Promise.all(["space", "items", "roles"].map(n => ctx.require(n)));
  const personOf = () => (ctx.space ? null : (/^u\/(did:[^/]+)/.exec(ctx.sub ?? "")?.[1] ?? null));

  async function of({ kind, kinds = [kind], app = ctx.route.replace(/^\//, ""), yours = "Yours", saves = true } = {}) {
    const me = await space.me.strict();
    const discover = ctx.space === "discover";
    const listed = ctx.space && !discover ? await space.mine.strict() : [];
    const mineSp = listed.find(s => s.id === ctx.space) ?? null;
    const app_ = ctx.apps.find(a => a.route === `/${app}`);
    // A space this person is NOT in (or anyone, for a guest): opened FROM OUTSIDE where the space lets anyone read this
    // app — its public description, its public acts' rules (the app on, its kind's `read` policy "anyone"); else said.
    let sp = mineSp;
    if (ctx.space && !discover && !sp) {
      const desc = await items.publicSpace(ctx.space, { wait: 10000 });
      const pr = desc ? await roles.ofPublic.strict(desc) : null;
      if (pr) await pr.settled;
      const domain = (await ctx.require("kinds")).policyDomain(kind);
      // (Both refusals are ANSWERS, not failures: `expected` — the loader says them, never as a fault. None is one while
      // their list is not whole here, a device just logged in: they may be in it — the loader looks again.)
      const refuse = listed.complete === false && me ? () => new Fault("not-yet", "still arriving", { message: "your list of spaces is still arriving on this device" }) : said => said;
      if (!desc) throw refuse(new Fault("refused-expected", "not in that space", { message: await notListed() }));
      // Why not, said (its public rules: the app not on there, or who reads it) — the one rule (`opensFromOutside`).
      const { on, reads } = await outsideRule(pr, app, domain, { look: true });
      if (!on || reads !== "anyone") throw refuse(new Fault("refused-expected", "members only", { message: !me ? `${app_?.name ?? app} in ${space.shown(desc)} is for its members. If you are one, log in to open it.` : `${space.shown(desc)}'s ${app} is for its members (${on ? `read by: ${reads ?? "members"}` : "not public there"}): join it to open it` }));
      sp = { ...desc, outside: true };
    }
    // An app the space TURNED OFF: its Home instead (where its apps are added) — only on that certainty, an `app` act
    // turning it off that counted. Never because it looks unused while the acts are still arriving (a member's acts
    // merge in after "settled": the app would be sent away from a space that uses it).
    // ITS "YOURS", one name on every page (the manifest's: the app's own words — owner 10-22: "Yours" on one page, "Your
    // votes" on another, as each page named it).
    yours = app_?.yours ?? yours;
    if (sp)
      ctx.background("where: roles.of", roles
        .of.strict(sp)
        .then(async r => (await r.settled, r)).then(async r => {
          // (Awaited: in an app's frame a space's roles answer through its door, each a promise.)
          const last = (await r.acts("app")).filter(a => a.app === app).at(-1);
          if (last && !last.on && !(await r.apps()).includes(app) && ctx.space === sp.id && ctx.route === `/${app}`) location.replace(`#/s/${sp.id}`);
        }));
    const p = personOf();
    const person = p && p !== me ? p : null;
    // A GUEST (nobody logged in) has no "yours": an app with a public side opens its Discover, the address made so.
    const pub = (app_?.views ?? []).includes("public");
    const guestDiscover = !me && !discover && !sp && !person && pub;
    const who = discover || guestDiscover ? "discover" : sp ? "space" : person ? "person" : "mine";
    const base = who === "discover" ? `#/discover/${app}` : sp ? `#/s/${sp.id}/${app}` : person ? `#/${app}/u/${person}` : `#/${app}`;
    const sub = (p ? (ctx.sub ?? "").replace(/^u\/did:[^/]+\/?/, "") : (ctx.sub ?? "")).replace(/^\/+/, "");
    // (In an app's frame the address is the page's, not the frame's: `ctx.stay` is what a frame has. WebKit refuses a frame
    // written in place any address of its site, and the app did not start for a guest — 12-24.)
    if (guestDiscover && !ctx.stay) history.replaceState(history.state, "", `#/discover/${app}${sub ? `/${sub}` : ""}`), dispatchEvent(new CustomEvent("craftworks:address"));
    const saved = saves && who === "mine" && /^saved(\/|$)/.test(sub);
    // SHARED: items shared with chosen people (`share`: each in its own group) — by this person or with them.
    const shared = saves && who === "mine" && /^shared(\/|$)/.test(sub);
    const media = (await ctx.require("kinds")).sentTo(kinds[0]);
    // WHO YOU FOLLOW, YOUR FRIENDS: their items of this app (the one feed's sources).
    const following = !!me && who === "mine" && /^following(\/|$)/.test(sub);
    const friends = !!me && who === "mine" && /^friends(\/|$)/.test(sub);
    // THE READ: the place's items — a list's window, or (whole) every one; your Saved: what you saved of its kinds.
    const total = ctx.total("where.read", () => [], ({ kinds: ks = kinds, sort = "new", window = "all", whole = false, ...options } = {}) => {
      // THE ONE FEED (`items.feed`): each page its source — Saved, Shared, Following, Friends, Home (the public).
      const src = saved ? { saved: true } : shared ? { shared: true } : following ? { following: true } : friends ? { friends: true } : who === "discover" ? { home: true } : null;
      if (src) return items.feed.strict(src, { kinds: ks, sort, window, ...options });
      if (whole) return items.inPlaces.strict(sp ? { spaces: [sp] } : { people: [person ?? me] }, ks, { withVotes: false });
      // YOURS (owner 10-20): your items — your personal space's and what you wrote in the spaces you are in.
      return items.feed.strict(sp?.outside ? { space: sp, outside: true } : sp ? { space: sp.id } : person ? { person } : { yours: true }, { kinds: ks, sort, window, ...options });
    });
    // (SAVED is read strictly: not read yet, the view says so and reads again — never "nothing saved".)
    const read = saved ? Object.assign((...a) => total.strict(...a), { strict: total.strict }) : total;
    // THE TABS, in the same order in every app: in your space, the app's own page ("Your …"), then the app's extras,
    // then Discover (an app with a public side); elsewhere the extras alone.
    // THE APP's PLACES (You, each space with the app, Discover) are the SIDE PANEL's (`places.side`, owner 10-15) —
    // never listed in the menu as well.
    // Each entry's ROLE, where the side panel puts it (owner 10-15, YouTube's: Home · Subscriptions, then You): `home`, `find`,
    // `feed` (what you follow — `feed: true` where the app's own page IS its feed, as Videos'), `you` (yours, saved,
    // the app's extras unless they say otherwise), `create`.
    const tabs = (extra = [], { yoursOn = true, before = [], create = null, feed = false } = {}) => {
      const draw = () => {
      const home = who === "mine" || who === "discover";
      // THE SIDE PANEL, the same in every app (owner 10-21): EVERYONE (the public items: "Home" is the desktop alone), YOU (yours, following,
      // friends, saved, shared, the app's own), then SPACES: this person's, and FIND SPACES — the public ones with this app
      // (onlyabrak 12-25: it was "Discover", beside a page that shows every public item already).
      const top = [
        { label: "Everyone", href: `#/discover/${app}`, on: who === "discover" && !/^spaces(\/|$)/.test(sub) && !extra.some(e => e.role === "home" && e.on), role: "home" },
        // (Only an app a space can have: a paste is a person's own.)
        ...((app_?.views ?? []).includes("shared") ? [{ label: "Find spaces", href: `#/discover/${app}/spaces`, on: who === "discover" && /^spaces(\/|$)/.test(sub), role: "find" }] : []),
      ];
      // A GUEST: nothing of theirs (Yours, Saved) and nothing to make — Log in instead; once in, the page starts again
      // (as at Log out: nothing made for the guest reaches the session).
      ctx.actions[ctx.route] = !me
        ? [
            ...top,
            ...extra.filter(e => e.public).map(e => ({ role: "you", ...e })),
          ]
        : [
            ...top,
            ...before.map(e => ({ role: "you", ...e })),
            { label: yours, href: `#/${app}`, on: who === "mine" && !saved && !shared && !following && !friends && yoursOn, role: "you" },
            { label: "Following", href: `#/${app}/following`, on: following, role: "you" },
            { label: "Friends", href: `#/${app}/friends`, on: friends, role: "you" },
            ...(saves ? [{ label: "Saved", href: `#/${app}/saved`, on: saved || (shared && media), role: "you" }] : []),
            // (MEDIA is sent in a message, 12-29: no page of its own in the panel. What was shared before is still at that
            // address, which its Saved page names.)
            ...(saves && !media ? [{ label: "Shared", href: `#/${app}/shared`, on: shared, role: "you" }] : []),
            // (An extra of the OPEN SPACE's — `here` — beneath it; else yours.)
            ...extra.map(e => ({ role: e.here ? "here" : "you", ...e })),
            ...(create && who !== "person" && !sp?.outside ? [{ ...create, label: `＋ ${create.label}`, end: true, role: "create" }] : []),
          ];
      dispatchEvent(new CustomEvent("craftworks:actions"));
      };
      draw();
    };
    // ITS SETTINGS in a space (`…/settings`, an old address): one place for all of them, the space's settings page — sent
    // there; true when it was that address (the app draws nothing else then).
    const settings = async host => {
      if (sub !== "settings" || !sp || sp.outside) return false;
      // IN AN APP's FRAME: the host's to go there (its rules are the space's governance, never the app's; FOUNDATION §3).
      if (ctx.system) await ctx.system("settings", { kind, app, yours });
      else location.replace(await (await ctx.require("app-settings")).href(sp, app));
      return true;
    };
    // THE PLACE's NAME, for a page's head: the space's, the person's, or what this list is.
    const title = sp ? space.shown(sp) : person ? await (await ctx.require("directory")).shown(person) : who === "discover" ? "Everyone" : saved ? "Saved" : shared ? "Shared" : following ? "Following" : friends ? "Friends" : yours;
    return { title, settings, who, saved, shared, following, friends, outside: !!sp?.outside, others: who === "person" || who === "discover" || saved || following || friends || !!sp?.outside, discover: who === "discover", guest: !me, space: sp, person, me, sub, base, href: s => (s ? `${base}/${s}` : base), read, tabs };
  }
  // A SPACE NOT ON THE PUBLIC LIST, said: whether the list has answered whole, and that this page opens by itself should the
  // space come to be listed (`items.publicSpace` looks on).
  async function notListed() {
    const me = await space.me();
    const list = await ctx.optional("where: publicSpaces", items.publicSpaces(), () => null);
    if (!["present", "absent"].includes(list?.state?.s)) return `Still looking for this space. This page opens by itself when it is found.${me ? " If you have an invite code, choose “Join or make a space”." : " If you are in it, log in to open it."}`;
    const soon = " A space made public just now can take a minute to be found: this page then opens by itself.";
    return (me ? "You are not in this space, or this device has not received it yet. To join with an invite code, choose “Join or make a space”." : "This space is for its members only, or it was not found. If you are in it, log in to open it.") + soon;
  }
  // A SPACE OPENED FROM OUTSIDE in an app (the one rule — opening it here, and Discover listing it): the app on there
  // and its domain read by anyone (10-22: Board's panel listed spaces by their posts' reading, Discover by the app — each
  // showed one the other refused).
  // (`look`: a page is refused by it — looked at again, and shown again by itself once the space is opened to all.)
  async function outsideRule(pr, app, domain, { look = false } = {}) {
    await pr.settled;
    const said = { on: (await pr.apps()).includes(app), reads: await pr.policyIn(domain, "read") };
    if (look && !(said.on && said.reads === "anyone")) await pr.openLater(app, domain);
    return said;
  }
  async function opensFromOutside(desc, app) {
    const pr = await roles.ofPublic.strict(desc);
    const a = ctx.apps.find(x => x.route === `/${app}`);
    const domains = a?.needs?.length ? a.needs : ["text"];
    for (const d of domains) {
      const { on } = await outsideRule(pr, app, d);
      if (on && (await pr.readsAnyone(d))) return true;
    }
    return false;
  }
  // THE PUBLIC SPACES AN APP OPENS IN (the one list — Discover's page and any panel listing them draw it: 10-22, Board's
  // panel and Discover each kept a list of their own): `[{ d, pr }]`.
  // (Held per app — `ctx.held`, as `items.publicSpaces` is: given at once, made again behind it when what it reads changed.)
  // (No app: EVERY public space — the Spaces app's own list, 12-30.)
  const spacesHeld = new Map(); // app → ask
  const spacesFor = app => (spacesHeld.has(app) || spacesHeld.set(app, ctx.held(() => spacesNow(app))), spacesHeld.get(app)());
  // (CHAT is never read from outside — what is said is its members': found are the spaces with it that one can join.)
  const joinsFor = async (pr, app) => (await pr.settled, (await pr.apps()).includes(app) && ["anyone", "ask"].includes(await pr.policy("", "join")));
  // EACH SPACE's ANSWER HELD (`{ ok, pr }` per app and space): asked again only when THAT space's public roles change
  // (`pr.onChange`) — never on every data signal for every space (11-03, measured: a guest's Board asked `ofPublic`,
  // `apps` and `policyIn` of ~23 spaces twice a second, 5,520 calls in two minutes). A failure is not held (R4).
  const spaceHeld = new Map(); // `${app} ${id}` → Promise<{ ok, pr }>
  const followed = new Set();
  const spaceAnswer = (d, app) => {
    const k = `${app} ${d.id}`;
    return ctx.cache(spaceHeld, k, async () => {
      const pr = await roles.ofPublic.strict(d);
      if (!followed.has(k)) followed.add(k), pr.onChange(() => spaceHeld.delete(k));
      return { ok: app === "chat" ? await joinsFor(pr, app) : await opensFromOutside(d, app), pr };
    });
  };
  async function spacesNow(app) {
    const all = await items.publicSpaces();
    if (!app) return ctx.stated(await Promise.all(all.map(async d => ({ d, pr: await roles.ofPublic(d) }))), all.state);
    const got = await Promise.all(all.map(d => ctx.optional("where: opens from outside", spaceAnswer(d, app), () => ({ ok: false, pr: null }))));
    const out = all.map((d, i) => got[i].ok && { d, pr: got[i].pr }).filter(Boolean);
    // (Its read state as the list it is drawn from is: unknown while some spaces are not decided yet.)
    ctx.stated(out, all.state);
    return out;
  }
  // AN APP's FIND SPACES (`#/discover/<app>/spaces`): the public spaces that have this app on — each opened, joined
  // or followed there (`join-button`). The same page for every app (the loader draws it in the app's place).
  async function spacesPage(host, app) {
    const shown = ctx.apps.find(a => a.route === `/${app}`);
    // (Chat's own address draws it with Chat's menu: its Home is your messages.)
    if (shown?.entry === "personal") return void location.replace(`#/discover/${app}`);
    // ITS SIDE PANEL, as on every page of the app (`tabs`).
    // (As the app left it, its own lines too — Audio's Playlists — and none of a space's; opened first, the standard ones.)
    const had = (ctx.actions[ctx.route] ?? []).filter(e => e.role !== "here");
    if (had.some(e => e.role === "find")) menu(had.map(e => ({ ...e, on: e.role === "find" })));
    else (await of({ kind: (await ctx.require("kinds")).inDomain?.(shown?.needs?.[0] ?? "")?.[0] ?? "post", app })).tabs([]);
    (await ctx.require("find-spaces")).page(host, app);
  }
  // AN ITEM NOT FOUND, said: to a visitor, also that it may be private — with the way to log in.
  async function missing(text) {
    const theme = await ctx.require("theme");
    const gone = el => Object.assign(el, { notHere: true });
    if (await space.me()) return gone(theme.state(text));
    return gone(theme.state(`${text} If it is private and yours to see, log in to open it.`, { act: theme.h("button", { type: "button", className: "cw-btn", textContent: "Log in", onclick: () => void space.loginNeeded() }) }));
  }
  // A SPACE JUST JOINED whose keys are not all here yet (`space.awaited`), said: what is waited for, and that the page goes
  // on by itself. The line goes with the wait (`then`); null when nothing is waited for. (`apart`: an empty page's middle.)
  const ARRIVING = sp => `You are in ${space.shown(sp)}. What its members wrote is still locked here: one of their devices is sending this one the keys. That takes from a few seconds to a few minutes, and longer while no member's Freenet is running. It opens by itself, and you can leave this page meanwhile.`;
  async function arriving(sp, { apart = false, then = null } = {}) {
    // (Drawn as the space was joined, a page may still hold it as seen from outside: the one on this person's list.)
    if (sp?.outside) sp = (await space.mine()).find(s => s.id === sp.id);
    if (!sp || !(await space.awaited(sp))) return null;
    const theme = await ctx.require("theme");
    const line = apart ? theme.state(ARRIVING(sp)) : theme.h("p", { className: "cw-slow", role: "status", textContent: ARRIVING(sp) });
    line.dataset.arriving = sp.id;
    const again = async () => {
      if (line.isConnected && !(await space.awaited(sp)) && line.isConnected) (line.remove(), then?.());
    };
    ctx.every(line, 2000, () => ctx.background("where: a space just joined", again()));
    return line;
  }
  // …in a page drawn once (an app's list of a space): its place in it, looked at again for 10 s — a page drawn in the very
  // moment of joining is drawn before the space is on this person's list.
  async function arrivingIn(sp) {
    const box = (await ctx.require("theme")).h("div", { style: "display:contents" });
    let left = sp ? 5 : 0;
    const look = async () => {
      if (left-- <= 0 || box.firstChild) return void (left = 0);
      const line = await arriving(sp);
      if (line) box.replaceChildren(line);
    };
    await look();
    ctx.every(box, 2000, () => left > 0 && ctx.background("where: a space just joined", look()));
    return box;
  }
  // NOTHING TO SHOW, AND SOMETHING THERE THAT CANNOT BE OPENED (`space.lost`), said in the empty page's place — never "none"
  // for what may be there; null otherwise. Only an empty page asks: an old key nobody needs is never spoken of.
  async function unread(sp, { table } = {}) {
    if (!sp || sp.outside || (await space.awaited(sp)) || !(await space.lost(sp, table))) return null;
    return (await ctx.require("theme")).state(`Some of what was written in ${space.shown(sp)} can't be opened on this device. It is locked with a key that none of its members' devices has sent. If one of them still has it, it opens here by itself.`);
  }
  // AN ITEM OPENED BY ITS ADDRESS: `build()` makes its page (its reads strict). While a place it may be in has not answered
  // it says that it is still looking, and looks again as they do (`ctx.view`); one said to be not there is drawn if it comes.
  // Once drawn it is left alone: a comment being written or a film playing is never built again.
  async function opening(build) {
    const late = e => (["not-yet", "transient"].includes(e?.kind) ? null : Promise.reject(e));
    let first = await build().catch(late);
    if (first && !first.notHere) return first;
    const theme = await ctx.require("theme");
    const host = theme.h("div", { style: "display:contents" });
    const read = async () => {
      const had = first;
      first = null;
      return had ?? build();
    };
    const v = ctx.view(host, { read, empty: () => false, draw: page => (page.notHere || v.stop(), page), looks: { loading: () => theme.loading("Not found yet. Still asking your node for it…"), notRead: () => theme.loading("Not found yet. Still asking your node for it…") } });
    return host;
  }
  // A MENU of an OS page's own (Settings' sections, Mail's folders, the token pages): the ONE door for an app's entries
  // besides `tabs` — each its ROLE (`you`, or `create` for an ending action), told to the header and the side panel.
  // `route`: the page's (default: the one open).
  function menu(entries, route = ctx.route) {
    ctx.actions[route] = (entries ?? []).map(e => ({ role: e.end ? "create" : "you", ...e }));
    dispatchEvent(new CustomEvent("craftworks:actions"));
  }
  const key = () => `${ctx.space ?? ""}|${ctx.sub ?? ""}`;
  // AN APP DRAWN AGAIN for another address of its own (a link inside it: an item opened, one just made, another tab of
  // it): `onMove(el, draw)` — while `el` is on the page and the route is still the app's, once per new address. THE one
  // rule (every app had its own copy, some redrawing on any route event; Docs had none: 10-20, Create did nothing).
  function onMove(el, draw, route = ctx.route) {
    let drawn = key();
    const moved = () => {
      if (!el.isConnected) return removeEventListener("craftworks:route", moved);
      if (ctx.route !== route || key() === drawn) return;
      drawn = key();
      draw();
    };
    addEventListener("craftworks:route", moved);
    return () => removeEventListener("craftworks:route", moved); // (stop: an app mounted again in the same element)
  }
  return { of, menu, missing, notListed, arriving, arrivingIn, unread, opening, spacesPage, spacesFor, opensFromOutside, personOf, onMove, key, placeKey: () => `${ctx.space ?? ""}|${personOf() ?? ""}` };
}
